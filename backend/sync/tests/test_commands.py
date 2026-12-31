import io
import os

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from sync.models import MeasurementField
from sync.seed import SEED_FIELDS, SEED_TIMESTAMP


class SeedAndDesignerCommandTests(TestCase):
    def test_seed_fields_command_creates_all_27_fixed_fields(self):
        user = get_user_model().objects.create_user("designer", password="pass-12345")

        call_command("seed_fields", stdout=io.StringIO())

        fields = MeasurementField.objects.filter(owner=user)
        self.assertEqual(fields.count(), 27)
        self.assertEqual(
            {(str(f.id), f.name, f.gender, f.position) for f in fields},
            set(SEED_FIELDS),
        )
        stored = fields.get(name="neck", gender="M")
        self.assertEqual(stored.created_at.isoformat(), "2026-01-01T00:00:00+00:00")
        self.assertEqual(stored.updated_at.isoformat(), "2026-01-01T00:00:00+00:00")

    def test_seed_is_idempotent_and_never_overwrites(self):
        user = get_user_model().objects.create_user("designer", password="pass-12345")
        call_command("seed_fields", stdout=io.StringIO())

        cap = MeasurementField.objects.get(owner=user, name="cap", gender="M")
        cap.name = "cap base"
        cap.deleted_at = cap.updated_at
        cap.save()

        call_command("seed_fields", stdout=io.StringIO())

        self.assertEqual(MeasurementField.objects.filter(owner=user).count(), 27)
        cap.refresh_from_db()
        self.assertEqual(cap.name, "cap base")
        self.assertIsNotNone(cap.deleted_at)

    def test_seed_without_users_fails_clearly(self):
        with self.assertRaises(CommandError):
            call_command("seed_fields", stdout=io.StringIO())

    def test_seed_skip_if_no_users_is_a_quiet_noop(self):
        out = io.StringIO()
        call_command("seed_fields", "--skip-if-no-users", stdout=out)

        self.assertEqual(MeasurementField.objects.count(), 0)
        self.assertIn("No users exist yet", out.getvalue())

    def test_create_designer_creates_account_and_seeds(self):
        call_command(
            "create_designer",
            username="ada",
            password="strong-pass-1",
            stdout=io.StringIO(),
        )

        User = get_user_model()
        user = User.objects.get(username="ada")
        self.assertTrue(user.check_password("strong-pass-1"))
        self.assertFalse(user.is_staff)
        self.assertEqual(MeasurementField.objects.filter(owner=user).count(), 27)

    def test_create_designer_updates_password_without_reseeding(self):
        call_command("create_designer", username="ada", password="strong-pass-1", stdout=io.StringIO())
        MeasurementField.objects.filter(id=SEED_FIELDS[0][0]).update(name="neck base")

        call_command("create_designer", username="ada", password="another-pass-2", stdout=io.StringIO())

        user = get_user_model().objects.get(username="ada")
        self.assertTrue(user.check_password("another-pass-2"))
        self.assertEqual(MeasurementField.objects.get(id=SEED_FIELDS[0][0]).name, "neck base")
        self.assertEqual(MeasurementField.objects.filter(owner=user).count(), 27)

    def test_superuser_flag_grants_admin_access(self):
        call_command(
            "create_designer",
            username="ada",
            password="strong-pass-1",
            superuser=True,
            stdout=io.StringIO(),
        )
        user = get_user_model().objects.get(username="ada")
        self.assertTrue(user.is_staff and user.is_superuser)

    def test_rejects_short_password(self):
        with self.assertRaises(CommandError):
            call_command("create_designer", username="ada", password="short", stdout=io.StringIO())

    def test_password_can_come_from_environment(self):
        os.environ["DESIGNER_PASSWORD"] = "from-env-pass-9"
        try:
            call_command("create_designer", username="ada", stdout=io.StringIO())
        finally:
            os.environ.pop("DESIGNER_PASSWORD", None)
        self.assertTrue(
            get_user_model().objects.get(username="ada").check_password("from-env-pass-9")
        )
