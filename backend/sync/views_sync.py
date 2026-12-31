"""Push and pull endpoints.

Push is an idempotent upsert: records are matched by client-generated UUID and
only replaced when the incoming ``updated_at`` is strictly newer than the
stored one. Pull is a keyset-paginated stream ordered by
``(server_updated_at, id)`` across all three models, so a client can resume
with a cursor without missing or repeating rows.
"""

from __future__ import annotations

from datetime import datetime, timezone

from django.db import transaction
from django.db.models import Q
from django.utils import timezone as dj_timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import Customer, MeasurementField, MeasurementSet
from .serializers import (
    CustomerSerializer,
    MeasurementFieldSerializer,
    MeasurementSetSerializer,
    customer_payload,
    field_payload,
    iso,
    iso_cursor,
    parse_uuid,
    set_payload,
)

PUSH_LIMIT = 500
PULL_LIMIT = 200
PULL_MAX = 500

# Push order: a measurement set may reference a customer created in the same batch.
PUSH_ORDER = (
    ("fields", MeasurementField, MeasurementFieldSerializer),
    ("customers", Customer, CustomerSerializer),
    ("measurement_sets", MeasurementSet, MeasurementSetSerializer),
)


def _now_iso() -> str:
    return iso(dj_timezone.now())


def _parse_iso(value: str) -> datetime | None:
    try:
        text = value.strip()
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        parsed = datetime.fromisoformat(text)
    except (ValueError, AttributeError):
        return None
    if parsed.tzinfo is None:
        return None
    return parsed.astimezone(timezone.utc)


class _PushError(Exception):
    def __init__(self, payload: dict):
        super().__init__("push rejected")
        self.payload = payload


def _shared_from(cleaned: dict) -> dict:
    return {
        "id": cleaned["id"],
        "created_at": cleaned["created_at"],
        "updated_at": cleaned["updated_at"],
        "deleted_at": cleaned.get("deleted_at"),
    }


def _apply_model_fields(target, model, cleaned: dict) -> None:
    if model is MeasurementField:
        target.name = cleaned["name"]
        target.gender = cleaned["gender"]
        target.position = cleaned["position"]
    elif model is Customer:
        target.name = cleaned["name"]
        target.phone = cleaned["phone"]
        target.gender = cleaned["gender"]
        target.notes = cleaned["notes"]
    else:
        target.customer_id = cleaned["customer_id"]
        target.taken_at = cleaned["taken_at"]
        target.unit = cleaned["unit"]
        target.values = cleaned["values"]
        target.notes = cleaned["notes"]


def _create_record(model, cleaned: dict, owner):
    shared = _shared_from(cleaned)
    if model is MeasurementSet:
        customer = Customer.objects.filter(pk=cleaned["customer_id"], owner=owner).first()
        if customer is None:
            raise _PushError(
                {
                    "detail": (
                        f"Measurement set {cleaned['id']} refers to a customer that "
                        "does not exist on the server yet."
                    ),
                    "status": "rejected",
                }
            )
        return model.objects.create(owner=owner, customer=customer, **shared, **_model_extra(model, cleaned))

    return model.objects.create(owner=owner, **shared, **_model_extra(model, cleaned))


def _model_extra(model, cleaned: dict) -> dict:
    if model is MeasurementField:
        return {
            "name": cleaned["name"],
            "gender": cleaned["gender"],
            "position": cleaned["position"],
        }
    if model is Customer:
        return {
            "name": cleaned["name"],
            "phone": cleaned["phone"],
            "gender": cleaned["gender"],
            "notes": cleaned["notes"],
        }
    return {
        "taken_at": cleaned["taken_at"],
        "unit": cleaned["unit"],
        "values": cleaned["values"],
        "notes": cleaned["notes"],
    }


def _upsert_entity(serializer_class, model, items, owner, results):
    for index, raw in enumerate(items):
        serializer = serializer_class(data=raw)
        if not serializer.is_valid():
            raise _PushError(
                {"detail": f"Invalid {model._meta.model_name} at index {index}.", "errors": serializer.errors}
            )
        cleaned = serializer.validated_data
        record_id = cleaned["id"]
        incoming_updated = cleaned["updated_at"]

        if model is MeasurementSet:
            # The set's customer must exist and belong to the same owner.
            # Customers earlier in the same push have already been created.
            if not Customer.objects.filter(pk=cleaned["customer_id"], owner=owner).exists():
                raise _PushError(
                    {
                        "detail": (
                            f"Measurement set {record_id} refers to a customer that "
                            "does not exist on the server yet."
                        ),
                        "status": "rejected",
                    }
                )

        existing = model.objects.filter(pk=record_id).first()
        if existing is not None and existing.owner_id != owner.id:
            raise _PushError(
                {
                    "detail": f"{model._meta.model_name} {record_id} belongs to another account.",
                    "status": "rejected",
                }
            )

        if existing is not None:
            # Newest updated_at wins; equal timestamps keep the stored copy so a
            # replay of the same push changes nothing.
            if incoming_updated > existing.updated_at:
                for key, value in _shared_from(cleaned).items():
                    setattr(existing, key, value)
                _apply_model_fields(existing, model, cleaned)
                existing.save()
                results.append(
                    {"entity": model._meta.model_name, "id": str(record_id), "status": "updated"}
                )
            else:
                results.append(
                    {"entity": model._meta.model_name, "id": str(record_id), "status": "ignored"}
                )
            continue

        _create_record(model, cleaned, owner)
        results.append(
            {"entity": model._meta.model_name, "id": str(record_id), "status": "created"}
        )


@api_view(["POST"])
def push(request):
    data = request.data if isinstance(request.data, dict) else {}
    results: list[dict] = []

    try:
        with transaction.atomic():
            for entity, model, serializer_class in PUSH_ORDER:
                items = data.get(entity, [])
                if not isinstance(items, list):
                    raise _PushError({"detail": f"{entity} must be a list."})
                if len(items) > PUSH_LIMIT:
                    raise _PushError(
                        {
                            "detail": (
                                f"{entity} has more than {PUSH_LIMIT} records; "
                                "send it in batches."
                            ),
                            "status": "too_many",
                        }
                    )
                _upsert_entity(serializer_class, model, items, request.user, results)
    except _PushError as exc:
        return Response(exc.payload, status=status.HTTP_400_BAD_REQUEST)

    return Response({"results": results, "server_time": _now_iso()})


# --------------------------------------------------------------------------
# Pull
# --------------------------------------------------------------------------

PULL_MODELS = (
    (MeasurementField, "fields", field_payload),
    (Customer, "customers", customer_payload),
    (MeasurementSet, "measurement_sets", set_payload),
)


def _rows_after(model, owner, since, since_id, limit):
    qs = model.objects.filter(owner=owner)
    if since is not None:
        if since_id is not None:
            qs = qs.filter(
                Q(server_updated_at__gt=since) | Q(server_updated_at=since, id__gt=since_id)
            )
        else:
            qs = qs.filter(server_updated_at__gt=since)
    return list(qs.order_by("server_updated_at", "id")[:limit])


@api_view(["GET"])
def pull(request):
    since_raw = request.query_params.get("since")
    since_id_raw = request.query_params.get("since_id")
    limit_raw = request.query_params.get("limit", str(PULL_LIMIT))

    try:
        limit = int(limit_raw)
    except (TypeError, ValueError):
        return Response({"detail": "limit must be a whole number."}, status=400)
    if limit < 1 or limit > PULL_MAX:
        return Response({"detail": f"limit must be between 1 and {PULL_MAX}."}, status=400)

    since = None
    since_id = None
    if since_raw:
        since = _parse_iso(since_raw)
        if since is None:
            return Response(
                {"detail": "since must be an ISO timestamp with a timezone."}, status=400
            )
    if since_id_raw:
        since_id = parse_uuid(since_id_raw)
        if since_id is None:
            return Response({"detail": "since_id must be a UUID."}, status=400)

    # Fetch one extra row per model; the merged page is the first `limit` rows
    # in (server_updated_at, id) order. If the merged list holds more than a
    # page, the client should come back from the last row's cursor.
    candidates = []
    for model, entity, _payload in PULL_MODELS:
        for row in _rows_after(model, request.user, since, since_id, limit + 1):
            candidates.append((row.server_updated_at, str(row.id), entity, row))
    candidates.sort(key=lambda item: (item[0], item[1]))

    page = candidates[:limit]
    has_more = len(candidates) > limit

    changes = []
    for _at, _id, entity, row in page:
        payload = next(p for model, e, p in PULL_MODELS if model is type(row))
        item = {"entity": entity}
        item.update(payload(row))
        changes.append(item)

    # Always hand back the cursor of the last row on the page, including the
    # final page: that is how a client with fewer than one page of changes
    # advances its saved cursor instead of re-downloading everything.
    next_cursor = None
    if page:
        last_at, last_id = page[-1][0], page[-1][1]
        next_cursor = {"since": iso_cursor(last_at), "since_id": last_id}

    return Response(
        {
            "server_time": _now_iso(),
            "changes": changes,
            "next_cursor": next_cursor,
            "has_more": has_more,
        }
    )
