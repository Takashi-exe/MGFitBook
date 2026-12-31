"""Shared helpers for the sync test suite."""

from __future__ import annotations

import uuid

from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from sync.models import Customer, MeasurementField, MeasurementSet

BASE_TIME = "2026-01-01T09:00:00.000Z"
LATER_TIME = "2026-01-02T09:00:00.000Z"
EVEN_LATER = "2026-01-03T09:00:00.000Z"

MALE_NECK = "127cd312-2d58-57c8-b73a-814dc1f10922"
FEMALE_BUST = "b95e05c8-1a5e-5381-8380-82dab1bfe70f"


def make_user(username: str = "designer", password: str = "strong-pass-1", **extra):
    User = get_user_model()
    return User.objects.create_user(username=username, password=password, **extra)


def client_for(user) -> APIClient:
    from rest_framework.authtoken.models import Token

    token, _ = Token.objects.get_or_create(user=user)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
    return client


def customer_payload(
    *,
    id: str | None = None,
    name: str = "Ada Obi",
    phone: str = "08031234567",
    gender: str = "F",
    notes: str = "",
    created_at: str = BASE_TIME,
    updated_at: str = BASE_TIME,
    deleted_at: str | None = None,
) -> dict:
    return {
        "id": id or str(uuid.uuid4()),
        "name": name,
        "phone": phone,
        "gender": gender,
        "notes": notes,
        "created_at": created_at,
        "updated_at": updated_at,
        "deleted_at": deleted_at,
    }


def field_payload(
    *,
    id: str | None = None,
    name: str = "inseam",
    gender: str = "F",
    position: int = 0,
    created_at: str = BASE_TIME,
    updated_at: str = BASE_TIME,
    deleted_at: str | None = None,
) -> dict:
    return {
        "id": id or str(uuid.uuid4()),
        "name": name,
        "gender": gender,
        "position": position,
        "created_at": created_at,
        "updated_at": updated_at,
        "deleted_at": deleted_at,
    }


def set_payload(
    *,
    id: str | None = None,
    customer_id: str,
    taken_at: str = BASE_TIME,
    unit: str = "in",
    values: dict | None = None,
    notes: str = "",
    created_at: str = BASE_TIME,
    updated_at: str = BASE_TIME,
    deleted_at: str | None = None,
) -> dict:
    return {
        "id": id or str(uuid.uuid4()),
        "customer_id": customer_id,
        "taken_at": taken_at,
        "unit": unit,
        "values": {FEMALE_BUST: 36.5} if values is None else values,
        "notes": notes,
        "created_at": created_at,
        "updated_at": updated_at,
        "deleted_at": deleted_at,
    }
