"""Serializers that validate sync payloads and shape domain records.

Timestamps must be ISO 8601 strings with a UTC offset or ``Z``; naive
timestamps are rejected. They are returned as ISO 8601 in UTC with ``Z``
(the same shape the client stores), rounded to milliseconds except for pull
cursors, which keep full microsecond precision.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from rest_framework import serializers

from .models import Customer, MeasurementField, MeasurementSet

NO_TIMEZONE_ERROR = (
    "Timestamps must include a timezone, for example 2026-01-01T09:00:00Z."
)


def iso(value):
    """Millisecond ISO timestamp used for records and responses."""
    if value is None:
        return None
    return value.strftime("%Y-%m-%dT%H:%M:%S.") + f"{value.microsecond // 1000:03d}Z"


def iso_cursor(value):
    """Full microsecond ISO timestamp used only for pull cursors.

    Payload timestamps match the client's millisecond shape, but a cursor cut
    to milliseconds makes keyset pagination serve rows that share that
    millisecond a second time, so cursors keep every microsecond.
    """
    if value is None:
        return None
    return value.strftime("%Y-%m-%dT%H:%M:%S.%fZ")


class StrictDateTimeField(serializers.DateTimeField):
    """DateTimeField that rejects values without an explicit timezone."""

    def to_internal_value(self, value):
        if isinstance(value, str):
            text = value.strip()
            parse_text = text[:-1] + "+00:00" if text.endswith(("Z", "z")) else text
            try:
                parsed = datetime.fromisoformat(parse_text)
            except ValueError:
                parsed = None
            if parsed is not None and parsed.tzinfo is None:
                raise serializers.ValidationError(NO_TIMEZONE_ERROR)
        elif isinstance(value, datetime) and value.tzinfo is None:
            raise serializers.ValidationError(NO_TIMEZONE_ERROR)
        return super().to_internal_value(value)


def parse_uuid(value):
    if not isinstance(value, str):
        return None
    try:
        return uuid.UUID(value)
    except (ValueError, AttributeError, TypeError):
        return None


class BaseRecordSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    created_at = StrictDateTimeField()
    updated_at = StrictDateTimeField()
    deleted_at = StrictDateTimeField(required=False, allow_null=True, default=None)


class CustomerSerializer(BaseRecordSerializer):
    name = serializers.CharField(max_length=200, allow_blank=False)
    phone = serializers.CharField(max_length=60, allow_blank=True, default="")
    gender = serializers.ChoiceField(choices=["M", "F"])
    notes = serializers.CharField(allow_blank=True, default="")

    def validate_name(self, value):
        value = value.strip()
        if value == "":
            raise serializers.ValidationError("Name is required.")
        return value

    def validate_phone(self, value):
        return value.strip()


class MeasurementFieldSerializer(BaseRecordSerializer):
    name = serializers.CharField(max_length=120, allow_blank=False)
    gender = serializers.ChoiceField(choices=["M", "F"])
    position = serializers.IntegerField(min_value=0)

    def validate_name(self, value):
        value = value.strip()
        if value == "":
            raise serializers.ValidationError("Field name is required.")
        return value


class MeasurementSetSerializer(BaseRecordSerializer):
    customer_id = serializers.UUIDField()
    taken_at = StrictDateTimeField()
    unit = serializers.ChoiceField(choices=["in", "cm"])
    values = serializers.DictField()
    notes = serializers.CharField(allow_blank=True, default="")

    def validate_values(self, value):
        if not isinstance(value, dict) or len(value) == 0:
            raise serializers.ValidationError("values must contain at least one measurement.")
        cleaned = {}
        for key, number in value.items():
            if parse_uuid(key) is None:
                raise serializers.ValidationError(f'"{key}" is not a valid field id.')
            if isinstance(number, bool) or not isinstance(number, (int, float)):
                raise serializers.ValidationError(f'values["{key}"] must be a number.')
            if number <= 0 or number != number or number in (float("inf"), float("-inf")):
                raise serializers.ValidationError(
                    f'values["{key}"] must be greater than zero.'
                )
            cleaned[str(uuid.UUID(key))] = number
        return cleaned


def customer_payload(customer: Customer) -> dict:
    return {
        "id": str(customer.id),
        "created_at": iso(customer.created_at),
        "updated_at": iso(customer.updated_at),
        "deleted_at": iso(customer.deleted_at),
        "name": customer.name,
        "phone": customer.phone,
        "gender": customer.gender,
        "notes": customer.notes,
    }


def field_payload(field: MeasurementField) -> dict:
    return {
        "id": str(field.id),
        "created_at": iso(field.created_at),
        "updated_at": iso(field.updated_at),
        "deleted_at": iso(field.deleted_at),
        "name": field.name,
        "gender": field.gender,
        "position": field.position,
    }


def set_payload(measurement_set: MeasurementSet) -> dict:
    return {
        "id": str(measurement_set.id),
        "created_at": iso(measurement_set.created_at),
        "updated_at": iso(measurement_set.updated_at),
        "deleted_at": iso(measurement_set.deleted_at),
        "customer_id": str(measurement_set.customer_id),
        "taken_at": iso(measurement_set.taken_at),
        "unit": measurement_set.unit,
        "values": measurement_set.values,
        "notes": measurement_set.notes,
    }
