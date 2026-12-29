from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models

GENDER_CHOICES = [("M", "Male"), ("F", "Female")]
UNIT_CHOICES = [("in", "Inches"), ("cm", "Centimetres")]


class SyncRecord(models.Model):
    """Fields shared by every synced record.

    The client generates ``id`` as a UUID so records can be created offline.
    ``created_at`` and ``updated_at`` are client wall-clock timestamps and are
    stored exactly as sent; the server's own modification time is kept apart in
    ``server_updated_at`` (the pull cursor) and is never accepted from clients.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="+",
    )
    created_at = models.DateTimeField()
    updated_at = models.DateTimeField()
    deleted_at = models.DateTimeField(null=True, blank=True)
    server_updated_at = models.DateTimeField(auto_now=True, db_index=True)

    class Meta:
        abstract = True
        indexes = [
            models.Index(
                fields=["owner", "server_updated_at", "id"],
                name="%(app_label)s_%(class)s_cursor",
            ),
        ]


class Customer(SyncRecord):
    name = models.CharField(max_length=200)
    phone = models.CharField(max_length=60, blank=True, default="")
    gender = models.CharField(max_length=1, choices=GENDER_CHOICES)
    notes = models.TextField(blank=True, default="")

    class Meta(SyncRecord.Meta):
        abstract = False
        ordering = ["name", "created_at", "id"]

    def __str__(self) -> str:
        return self.name


class MeasurementField(SyncRecord):
    name = models.CharField(max_length=120)
    gender = models.CharField(max_length=1, choices=GENDER_CHOICES)
    position = models.PositiveIntegerField(default=0)

    class Meta(SyncRecord.Meta):
        abstract = False
        ordering = ["gender", "position", "name", "id"]

    def __str__(self) -> str:
        return f"{self.name} ({self.gender})"


class MeasurementSet(SyncRecord):
    # A soft-deleted customer keeps their sets; hard deletes are never exposed.
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="measurement_sets")
    taken_at = models.DateTimeField()
    unit = models.CharField(max_length=2, choices=UNIT_CHOICES, default="in")
    values = models.JSONField(default=dict)
    notes = models.TextField(blank=True, default="")

    class Meta(SyncRecord.Meta):
        abstract = False
        ordering = ["-taken_at", "id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(unit__in=["in", "cm"]),
                name="measurementset_unit_valid",
            ),
        ]

    def __str__(self) -> str:
        return f"Measurement set {self.id} for {self.customer_id}"
