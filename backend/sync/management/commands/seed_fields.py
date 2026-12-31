"""Insert the fixed-UUID measurement fields for one owner, if missing.

Idempotent: existing rows are never overwritten, so renamed or soft-deleted
seed fields stay that way.
"""

from datetime import datetime, timezone
import uuid

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from sync.models import MeasurementField
from sync.seed import SEED_FIELDS, SEED_TIMESTAMP


def seed_fields_for(owner, at: datetime | None = None) -> int:
    """Create missing seed fields for ``owner`` and return how many were added."""
    timestamp = at or datetime.fromisoformat(SEED_TIMESTAMP.replace("Z", "+00:00"))
    ids = [uuid.UUID(field[0]) for field in SEED_FIELDS]
    existing = set(
        MeasurementField.objects.filter(pk__in=ids, owner=owner).values_list("pk", flat=True)
    )

    created = 0
    for field_id, name, gender, position in SEED_FIELDS:
        pk = uuid.UUID(field_id)
        if pk in existing:
            continue
        MeasurementField.objects.create(
            id=pk,
            owner=owner,
            name=name,
            gender=gender,
            position=position,
            created_at=timestamp,
            updated_at=timestamp,
        )
        created += 1
    return created


class Command(BaseCommand):
    help = "Create the 27 fixed measurement fields for a user (idempotent)."

    def add_arguments(self, parser):
        parser.add_argument("--username", help="Owner of the fields. Defaults to the first user.")
        parser.add_argument(
            "--skip-if-no-users",
            action="store_true",
            help="Exit quietly when no user exists yet (used by the Render build script).",
        )

    def handle(self, *args, **options):
        User = get_user_model()
        username = options.get("username")
        if username:
            user = User.objects.filter(username=username).first()
            if user is None:
                raise CommandError(f"No user named {username!r}.")
        else:
            user = User.objects.order_by("id").first()
            if user is None:
                if options.get("skip_if_no_users"):
                    self.stdout.write(
                        "No users exist yet; skipping seed fields. "
                        "Run create_designer to create the account and seed its fields."
                    )
                    return
                raise CommandError(
                    "No users exist yet. Run create_designer first."
                )

        created = seed_fields_for(user)
        self.stdout.write(
            self.style.SUCCESS(
                f"{created} seed field(s) created for {user.get_username()}; "
                f"{len(SEED_FIELDS) - created} already present."
            )
        )
