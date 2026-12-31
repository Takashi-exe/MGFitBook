from django.test import TestCase

from sync.models import Customer, MeasurementField, MeasurementSet

from .helpers import (
    BASE_TIME,
    EVEN_LATER,
    FEMALE_BUST,
    LATER_TIME,
    MALE_NECK,
    client_for,
    customer_payload,
    field_payload,
    make_user,
    set_payload,
)


class PushTests(TestCase):
    def setUp(self):
        self.user = make_user()
        self.client = client_for(self.user)

    def push(self, **payload):
        return self.client.post("/api/sync/push/", payload, format="json")

    def test_creates_records_and_returns_statuses(self):
        customer = customer_payload()
        field = field_payload()
        measurement_set = set_payload(customer_id=customer["id"])

        response = self.push(
            customers=[customer],
            fields=[field],
            measurement_sets=[measurement_set],
        )

        self.assertEqual(response.status_code, 200, response.content)
        statuses = {(item["entity"], item["status"]) for item in response.json()["results"]}
        self.assertEqual(
            statuses,
            {
                ("customer", "created"),
                ("measurementfield", "created"),
                ("measurementset", "created"),
            },
        )
        saved = Customer.objects.get(pk=customer["id"])
        self.assertEqual(saved.owner, self.user)
        self.assertEqual(saved.name, "Ada Obi")
        stored_set = MeasurementSet.objects.get(pk=measurement_set["id"])
        self.assertEqual(stored_set.customer_id, saved.id)
        self.assertEqual(stored_set.values, {FEMALE_BUST: 36.5})

    def test_replaying_the_same_push_is_idempotent(self):
        payload = {
            "customers": [customer_payload()],
            "fields": [field_payload(id=MALE_NECK, gender="M", name="neck")],
        }
        first = self.push(**payload)
        self.assertEqual(first.status_code, 200, first.content)

        before = Customer.objects.get()

        second = self.push(**payload)
        self.assertEqual(second.status_code, 200, second.content)
        self.assertEqual({item["status"] for item in second.json()["results"]}, {"ignored"})
        self.assertEqual(Customer.objects.count(), 1)
        self.assertEqual(MeasurementField.objects.count(), 1)
        self.assertEqual(Customer.objects.get().server_updated_at, before.server_updated_at)

    def test_newer_updated_at_wins_and_older_is_ignored(self):
        customer = customer_payload(name="Old name")
        self.assertEqual(self.push(customers=[customer]).status_code, 200)
        original_server_updated = Customer.objects.get().server_updated_at

        older = customer_payload(
            id=customer["id"], name="Older name", updated_at=BASE_TIME, created_at=BASE_TIME
        )
        self.assertEqual(self.push(customers=[older]).status_code, 200)
        self.assertEqual(Customer.objects.get().name, "Old name")

        newer = customer_payload(
            id=customer["id"],
            name="New name",
            updated_at=LATER_TIME,
            created_at=BASE_TIME,
            deleted_at=None,
        )
        response = self.push(customers=[newer])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["results"][0]["status"], "updated")
        saved = Customer.objects.get()
        self.assertEqual(saved.name, "New name")
        self.assertGreater(saved.server_updated_at, original_server_updated)

    def test_soft_delete_propagates(self):
        customer = customer_payload()
        self.push(customers=[customer])

        deleted = customer_payload(
            id=customer["id"], updated_at=LATER_TIME, created_at=BASE_TIME, deleted_at=LATER_TIME
        )
        response = self.push(customers=[deleted])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["results"][0]["status"], "updated")
        self.assertIsNotNone(Customer.objects.get(pk=customer["id"]).deleted_at)

    def test_equal_timestamp_keeps_the_stored_copy(self):
        customer = customer_payload(name="Server copy")
        self.push(customers=[customer])
        tampered = customer_payload(id=customer["id"], name="Other text")

        response = self.push(customers=[tampered])

        self.assertEqual(response.json()["results"][0]["status"], "ignored")
        self.assertEqual(Customer.objects.get().name, "Server copy")

    def test_validation_errors_reject_the_whole_batch(self):
        good = customer_payload()
        bad = customer_payload(gender="X", updated_at=EVEN_LATER)

        response = self.push(customers=[good, bad])

        self.assertEqual(response.status_code, 400)
        # Nothing from the rejected batch is saved.
        self.assertEqual(Customer.objects.count(), 0)

    def test_rejects_bad_values_and_unknown_customer(self):
        customer = customer_payload()
        bad_values = set_payload(customer_id=customer["id"], values={FEMALE_BUST: -1})
        self.assertEqual(
            self.push(customers=[customer], measurement_sets=[bad_values]).status_code, 400
        )
        self.assertEqual(MeasurementSet.objects.count(), 0)

        missing_customer = set_payload(customer_id="00000000-0000-4000-8000-000000000000")
        self.assertEqual(
            self.push(customers=[customer], measurement_sets=[missing_customer]).status_code, 400
        )

        empty_values = set_payload(customer_id=customer["id"], values={})
        self.assertEqual(
            self.push(customers=[customer], measurement_sets=[empty_values]).status_code, 400
        )

    def test_set_can_reference_a_customer_created_in_the_same_push(self):
        customer = customer_payload()
        measurement_set = set_payload(customer_id=customer["id"])

        response = self.push(customers=[customer], measurement_sets=[measurement_set])

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(MeasurementSet.objects.count(), 1)

    def test_rejects_records_owned_by_another_account(self):
        other = make_user("other", "other-pass-1")
        foreign = customer_payload()
        Customer.objects.create(
            id=foreign["id"],
            owner=other,
            name="Not yours",
            gender="F",
            created_at="2026-01-01T09:00:00Z",
            updated_at="2026-01-01T09:00:00Z",
        )

        response = self.push(
            customers=[customer_payload(id=foreign["id"], name="Hijack", updated_at=EVEN_LATER)],
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("another account", response.json()["detail"])
        self.assertEqual(Customer.objects.get(pk=foreign["id"]).name, "Not yours")

    def test_payload_must_be_well_formed(self):
        self.assertEqual(self.push(customers="not a list").status_code, 400)
        bad_uuid = customer_payload(id="not-a-uuid")
        self.assertEqual(self.push(customers=[bad_uuid]).status_code, 400)
        naive_time = customer_payload(created_at="2026-01-01T09:00:00")
        self.assertEqual(self.push(customers=[naive_time]).status_code, 400)

    def test_rejects_timestamps_without_a_timezone(self):
        naive = "2026-01-01T09:00:00"
        for field_name in ("created_at", "updated_at", "deleted_at"):
            payload = customer_payload(**{field_name: naive})
            response = self.push(customers=[payload])
            self.assertEqual(response.status_code, 400, field_name)
            self.assertIn("timezone", str(response.json()), field_name)
        self.assertEqual(Customer.objects.count(), 0)

        customer = customer_payload()
        naive_set = set_payload(customer_id=customer["id"], taken_at=naive)
        self.assertEqual(
            self.push(customers=[customer], measurement_sets=[naive_set]).status_code, 400
        )
        self.assertEqual(Customer.objects.count(), 0)
        self.assertEqual(MeasurementSet.objects.count(), 0)

    def test_accepts_explicit_offsets_and_stores_them_in_utc(self):
        customer = customer_payload(
            created_at="2026-01-01T10:00:00+01:00",
            updated_at="2026-01-01T10:00:00+01:00",
        )
        response = self.push(customers=[customer])
        self.assertEqual(response.status_code, 200, response.content)
        stored = Customer.objects.get(pk=customer["id"])
        self.assertEqual(stored.updated_at.isoformat(), "2026-01-01T09:00:00+00:00")
        self.assertEqual(stored.created_at.isoformat(), "2026-01-01T09:00:00+00:00")

    def test_empty_values_are_rejected(self):
        customer = customer_payload()
        empty = set_payload(customer_id=customer["id"], values={})
        # The helper must keep an explicit empty dict instead of substituting
        # the default measurement, or this test would never send {}.
        self.assertEqual(empty["values"], {})
        response = self.push(customers=[customer], measurement_sets=[empty])
        self.assertEqual(response.status_code, 400)
        self.assertEqual(MeasurementSet.objects.count(), 0)
