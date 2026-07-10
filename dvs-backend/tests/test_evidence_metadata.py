"""
Tests for app/services/evidence_metadata.py

Covers:
  - validate_metadata: required fields, unknown fields, date format, future dates,
    valid_until before valid_from, all evidence types
  - metadata_canonical_hash: stable output, order-independent
  - compute_membership_status: ACTIVE, EXPIRED, missing, invalid
  - compute_clearance_status: VALID, EXPIRED, missing, invalid
"""
import pytest
from datetime import date, timedelta

from fastapi import HTTPException

from app.services.evidence_metadata import (
    compute_clearance_status,
    compute_membership_status,
    metadata_canonical_hash,
    validate_metadata,
)


# ── validate_metadata ─────────────────────────────────────────────────────────

def test_full_transcript_accepts_empty_metadata():
    result = validate_metadata("full_transcript", {})
    assert result == {}


def test_attendance_requires_event_name_and_event_date():
    with pytest.raises(HTTPException) as exc:
        validate_metadata("attendance", {})
    assert exc.value.status_code == 422
    assert "event_name" in exc.value.detail or "event_date" in exc.value.detail


def test_attendance_valid_metadata_passes():
    result = validate_metadata("attendance", {
        "event_name": "Annual Conference",
        "event_date": "2025-03-15",
    })
    assert result["event_name"] == "Annual Conference"


def test_membership_requires_three_fields():
    with pytest.raises(HTTPException) as exc:
        validate_metadata("membership", {"membership_type": "Gold"})
    assert exc.value.status_code == 422
    assert "valid_from" in exc.value.detail or "valid_until" in exc.value.detail


def test_membership_valid_metadata_passes():
    result = validate_metadata("membership", {
        "membership_type": "Gold",
        "valid_from": "2024-01-01",
        "valid_until": "2026-12-31",
    })
    assert result["membership_type"] == "Gold"


def test_clearance_requires_issue_date():
    with pytest.raises(HTTPException) as exc:
        validate_metadata("clearance", {})
    assert exc.value.status_code == 422
    assert "issue_date" in exc.value.detail


def test_unknown_metadata_field_is_rejected():
    with pytest.raises(HTTPException) as exc:
        validate_metadata("full_transcript", {"hacker_field": "x"})
    assert exc.value.status_code == 422
    assert "hacker_field" in exc.value.detail


def test_invalid_date_format_is_rejected():
    with pytest.raises(HTTPException) as exc:
        validate_metadata("attendance", {
            "event_name": "Conference",
            "event_date": "15-03-2025",  # wrong format
        })
    assert exc.value.status_code == 422
    assert "YYYY-MM-DD" in exc.value.detail


def test_future_event_date_is_rejected():
    future = (date.today() + timedelta(days=10)).isoformat()
    with pytest.raises(HTTPException) as exc:
        validate_metadata("attendance", {
            "event_name": "Future Event",
            "event_date": future,
        })
    assert exc.value.status_code == 422
    assert "future" in exc.value.detail


def test_valid_until_before_valid_from_is_rejected():
    with pytest.raises(HTTPException) as exc:
        validate_metadata("membership", {
            "membership_type": "Silver",
            "valid_from": "2025-06-01",
            "valid_until": "2024-01-01",  # before valid_from
        })
    assert exc.value.status_code == 422
    assert "valid_until" in exc.value.detail


def test_unknown_evidence_type_is_rejected():
    with pytest.raises(HTTPException) as exc:
        validate_metadata("fake_type", {})
    assert exc.value.status_code == 422
    assert "Unknown evidence type" in exc.value.detail


def test_none_evidence_type_accepts_empty_metadata():
    result = validate_metadata("none", {})
    assert result == {}


# ── metadata_canonical_hash ───────────────────────────────────────────────────

def test_canonical_hash_is_stable():
    meta = {"event_name": "Conference", "event_date": "2025-03-15"}
    h1 = metadata_canonical_hash(meta)
    h2 = metadata_canonical_hash(meta)
    assert h1 == h2
    assert len(h1) == 64  # SHA-256 hex


def test_canonical_hash_is_order_independent():
    meta1 = {"b": "2", "a": "1"}
    meta2 = {"a": "1", "b": "2"}
    assert metadata_canonical_hash(meta1) == metadata_canonical_hash(meta2)


def test_canonical_hash_differs_for_different_values():
    h1 = metadata_canonical_hash({"key": "value1"})
    h2 = metadata_canonical_hash({"key": "value2"})
    assert h1 != h2


# ── compute_membership_status ─────────────────────────────────────────────────

def test_membership_status_active_for_future_date():
    future = (date.today() + timedelta(days=30)).isoformat()
    assert compute_membership_status({"valid_until": future}) == "ACTIVE"


def test_membership_status_expired_for_past_date():
    past = (date.today() - timedelta(days=1)).isoformat()
    assert compute_membership_status({"valid_until": past}) == "EXPIRED"


def test_membership_status_unknown_when_no_valid_until():
    assert compute_membership_status({}) == "UNKNOWN"


def test_membership_status_unknown_for_invalid_date():
    assert compute_membership_status({"valid_until": "not-a-date"}) == "UNKNOWN"


# ── compute_clearance_status ──────────────────────────────────────────────────

def test_clearance_status_valid_for_future_date():
    future = (date.today() + timedelta(days=30)).isoformat()
    assert compute_clearance_status({"valid_until": future}) == "VALID"


def test_clearance_status_expired_for_past_date():
    past = (date.today() - timedelta(days=1)).isoformat()
    assert compute_clearance_status({"valid_until": past}) == "EXPIRED"


def test_clearance_status_valid_when_no_valid_until():
    # No expiry means indefinitely valid
    assert compute_clearance_status({}) == "VALID"


def test_clearance_status_valid_for_invalid_date():
    # Invalid date is treated as valid (fail-open for clearance)
    assert compute_clearance_status({"valid_until": "bad-date"}) == "VALID"
