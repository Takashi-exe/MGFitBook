"""Create the single designer account and seed the fixed fields."""

import getpass
import os
import uuid

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from sync.management.commands.seed_fields import seed_fields_for
from sync.models import MeasurementField
from sync.seed import SEED_FIELDS


class Command(BaseCommand):
    help = "Create (or update) the designer account used for sync, then seed fields."

    def add_arguments(self, parser):
        parser.add_argument("--username", default="designer")
        parser.add_argument(
            "--password",
            help="Password. Falls back to DESIGNER_PASSWORD env var, then a hidden prompt.",
        )
        parser.add_argument(
            "--superuser",
            action="store_true",
            help="Also allow this account to sign in to /admin/.",
        )

    def handle(self, *args, **options):
        username = options["username"].strip()
        if not username:
            raise CommandError("Username cannot be empty.")

        password = options.get("password") or os.environ.get("DESIGNER_PASSWORD")
        if not password:
            password = getpass.getpass("Password: ")
            confirm = getpass.getpass("Repeat password: ")
            if password != confirm:
                raise CommandError("Passwords did not match.")
        if len(password) < 8:
            raise CommandError("Use a password of at least 8 characters.")

        User = get_user_model()
        user, created = User.objects.get_or_create(
            username=username,
            defaults={"is_staff": bool(options["superuser"])},
        )
        user.set_password(password)
        if options["superuser"]:
            user.is_staff = True
            user.is_superuser = True
        user.save()

        seeded = seed_fields_for(user)
        action = "Created" if created else "Updated password for"
        self.stdout.write(
            self.style.SUCCESS(f"{action} {username!r}. {seeded} seed field(s) added.")
        )

        # Guard against another user's rows occupying the same fixed IDs.
        seed_ids = [uuid.UUID(field[0]) for field in SEED_FIELDS]
        foreign = MeasurementField.objects.filter(pk__in=seed_ids).exclude(owner=user).count()
        if foreign:
            self.stdout.write(
                self.style.WARNING(
                    f"{foreign} seed field(s) already belonged to another user and were left alone."
                )
            )
