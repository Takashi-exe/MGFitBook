from datetime import datetime, timedelta, timezone as dt_timezone

from django.test import TestCase
from django.utils import timezone

from sync.models import Customer

from .helpers import (
    BASE_TIME,
    LATER_TIME,
    MALE_NECK,
    client_for,
    customer_payload,
    field_payload,
    make_user,
    set_payload,
    FEMALE_BUST,
)


class PullTests(TestCase):
    def setUp(self):
        self.user = make_user()
        self.client = client_for(self.user)

    def pull(self, **params):
        response = self.client.get("/api/sync/pull/", params)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_empty_pull_has_no_changes_or_cursor(self):
        body = self.pull()
        self.assertEqual(body["changes"], [])
        self.assertIsNone(body["next_cursor"])
        self.assertFalse(body["has_more"])
        self.assertIn("server_time", body)

    def test_pull_returns_only_domain_fields_with_entity_tags(self):
        customer = customer_payload()
        self.client.post(
            "/api/sync/push/",
            {"customers": [customer], "fields": [field_payload()]},
            format="json",
        )

        body = self.pull()
        entities = {item["entity"] for item in body["changes"]}
        self.assertEqual(entities, {"customers", "fields"})

        pulled = next(item for item in body["changes"] if item["entity"] == "customers")
        self.assertEqual(pulled["id"], customer["id"])
        self.assertEqual(pulled["name"], "Ada Obi")
        self.assertEqual(pulled["created_at"], BASE_TIME)
        for hidden in ("owner", "server_updated_at"):
            self.assertNotIn(hidden, pulled)

    def test_cursor_paging_visits_every_record_once(self):
        customers = [customer_payload(name=f"Customer {i}") for i in range(5)]
        self.client.post("/api/sync/push/", {"customers": customers}, format="json")

        seen = []
        cursor = {}
        pages = 0
        while True:
            body = self.pull(limit=2, **cursor)
            pages += 1
            seen.extend(item["id"] for item in body["changes"])
            if not body["has_more"]:
                # The last page still carries the cursor of its last row so a
                # client can save its position without another round trip.
                self.assertIsNotNone(body["next_cursor"])
                after = self.pull(
                    limit=2,
                    since=body["next_cursor"]["since"],
                    since_id=body["next_cursor"]["since_id"],
                )
                self.assertEqual(after["changes"], [])
                self.assertIsNone(after["next_cursor"])
                break
            self.assertIsNotNone(body["next_cursor"])
            cursor = {
                "since": body["next_cursor"]["since"],
                "since_id": body["next_cursor"]["since_id"],
            }
            self.assertLess(pages, 10)

        self.assertEqual(len(seen), 5)
        self.assertEqual(len(set(seen)), 5)
        self.assertEqual({c["id"] for c in customers}, set(seen))
        self.assertGreater(pages, 1)

    def test_equal_server_timestamps_use_the_id_tiebreaker(self):
        same_time = datetime(2026, 1, 1, 12, 0, tzinfo=dt_timezone.utc)
        items = [customer_payload(name=f"Tie {i}") for i in range(3)]
        for item in items:
            Customer.objects.create(
                id=item["id"],
                owner=self.user,
                name=item["name"],
                gender="F",
                created_at=same_time,
                updated_at=same_time,
            )
            Customer.objects.filter(pk=item["id"]).update(server_updated_at=same_time)

        first = self.pull(limit=1)
        self.assertEqual(len(first["changes"]), 1)
        self.assertTrue(first["has_more"])
        first_id = first["changes"][0]["id"]

        second = self.pull(
            limit=2,
            since=first["next_cursor"]["since"],
            since_id=first["next_cursor"]["since_id"],
        )
        second_ids = [item["id"] for item in second["changes"]]

        self.assertEqual(len(second_ids), 2)
        self.assertNotIn(first_id, second_ids)
        self.assertFalse(second["has_more"])
        self.assertEqual(set(second_ids) | {first_id}, {item["id"] for item in items})

    def test_pull_is_scoped_to_the_owner(self):
        other = make_user("other", "other-pass-1")
        other_client = client_for(other)
        other_client.post(
            "/api/sync/push/",
            {"customers": [customer_payload(name="Not visible")]},
            format="json",
        )
        self.client.post(
            "/api/sync/push/",
            {"customers": [customer_payload(name="Mine")]},
            format="json",
        )

        body = self.pull()

        self.assertEqual([item["name"] for item in body["changes"]], ["Mine"])

    def test_cursor_keeps_microsecond_precision(self):
        ids = [
            "00000000-0000-4000-8000-000000000001",
            "00000000-0000-4000-8000-000000000002",
        ]
        # Both rows fall inside the same millisecond, so a millisecond-rounded
        # cursor would serve the first row again on the next page.
        times = [
            datetime(2026, 1, 1, 12, 0, 0, 100_500, tzinfo=dt_timezone.utc),
            datetime(2026, 1, 1, 12, 0, 0, 100_900, tzinfo=dt_timezone.utc),
        ]
        for index, (record_id, at) in enumerate(zip(ids, times)):
            Customer.objects.create(
                id=record_id,
                owner=self.user,
                name=f"Customer {index}",
                gender="F",
                created_at=at,
                updated_at=at,
            )
            Customer.objects.filter(pk=record_id).update(server_updated_at=at)

        first = self.pull(limit=1)
        self.assertEqual([item["id"] for item in first["changes"]], [ids[0]])
        self.assertTrue(first["has_more"])
        cursor = first["next_cursor"]
        self.assertEqual(cursor["since"], "2026-01-01T12:00:00.100500Z")
        self.assertEqual(cursor["since_id"], ids[0])

        second = self.pull(limit=5, since=cursor["since"], since_id=cursor["since_id"])
        self.assertEqual([item["id"] for item in second["changes"]], [ids[1]])
        self.assertFalse(second["has_more"])

    def test_last_page_returns_the_cursor_of_its_last_row(self):
        customer = customer_payload()
        self.client.post("/api/sync/push/", {"customers": [customer]}, format="json")

        body = self.pull()

        self.assertFalse(body["has_more"])
        stored = Customer.objects.get(pk=customer["id"])
        self.assertEqual(
            body["next_cursor"],
            {
                "since": stored.server_updated_at.strftime("%Y-%m-%dT%H:%M:%S.%fZ"),
                "since_id": customer["id"],
            },
        )
        # Resuming from that cursor returns nothing new.
        again = self.pull(since=body["next_cursor"]["since"], since_id=body["next_cursor"]["since_id"])
        self.assertEqual(again["changes"], [])
        self.assertIsNone(again["next_cursor"])

    def test_rejects_bad_cursor_and_limits(self):
        self.assertEqual(
            self.client.get("/api/sync/pull/", {"since": "yesterday"}).status_code, 400
        )
        self.assertEqual(
            self.client.get("/api/sync/pull/", {"since": "2026-01-01T09:00:00"}).status_code,
            400,
        )
        self.assertEqual(
            self.client.get("/api/sync/pull/", {"since_id": "nope"}).status_code, 400
        )
        self.assertEqual(self.client.get("/api/sync/pull/", {"limit": "0"}).status_code, 400)
        self.assertEqual(self.client.get("/api/sync/pull/", {"limit": "abc"}).status_code, 400)
        self.assertEqual(self.client.get("/api/sync/pull/", {"limit": "9999"}).status_code, 400)

    def test_updated_records_reappear_after_their_cursor(self):
        customer = customer_payload()
        self.client.post("/api/sync/push/", {"customers": [customer]}, format="json")
        boundary = self.pull()["server_time"]

        self.client.post(
            "/api/sync/push/",
            {
                "customers": [
                    customer_payload(id=customer["id"], name="Renamed", updated_at=LATER_TIME)
                ]
            },
            format="json",
        )
        changed = self.pull(since=boundary)

        self.assertEqual([item["id"] for item in changed["changes"]], [customer["id"]])
        self.assertEqual(changed["changes"][0]["name"], "Renamed")

    def test_mixed_entities_are_interleaved_and_sets_carry_values(self):
        customer = customer_payload()
        measurement_set = set_payload(customer_id=customer["id"], values={FEMALE_BUST: 38.25})
        self.client.post(
            "/api/sync/push/",
            {
                "customers": [customer],
                "measurement_sets": [measurement_set],
                "fields": [field_payload(id=MALE_NECK, gender="M", name="neck")],
            },
            format="json",
        )

        body = self.pull()

        by_entity = {}
        for item in body["changes"]:
            by_entity.setdefault(item["entity"], []).append(item)
        self.assertEqual(set(by_entity), {"customers", "fields", "measurement_sets"})
        self.assertEqual(by_entity["measurement_sets"][0]["values"], {FEMALE_BUST: 38.25})
        self.assertEqual(by_entity["measurement_sets"][0]["customer_id"], customer["id"])
        self.assertEqual(by_entity["fields"][0]["position"], 0)
        self.assertEqual(by_entity["fields"][0]["updated_at"], BASE_TIME)
