"""
Tests for app/services/email_service.py

Covers:
  - Cooldown: second call within cooldown window is suppressed
  - Cooldown: call after cooldown window is sent
  - Dict cap: evicts oldest entry when _VERIFICATION_NOTICE_MAX_ENTRIES is hit
"""
import time
from unittest.mock import patch

import app.services.email_service as email_mod
from app.services.email_service import (
    send_bulk_pending_approval_admin_notice,
    send_document_verification_notice,
    _VERIFICATION_NOTICE_MAX_ENTRIES,
)


def _call_notice(doc_id: str, outcome: str = "VERIFIED") -> None:
    send_document_verification_notice(
        institution_name="Test University",
        to_email="admin@test.ac.rw",
        public_document_id=doc_id,
        verifier_ip="1.2.3.4",
        checked_at="2026-01-01T00:00:00",
        outcome=outcome,
    )


def test_verification_notice_suppressed_within_cooldown():
    doc_id = "NOTICE-COOLDOWN-001"
    email_mod._verification_notice_sent.pop(doc_id, None)

    sent = []
    with patch.object(email_mod, "_send_email", side_effect=lambda *a, **kw: sent.append(1)):
        _call_notice(doc_id)
        _call_notice(doc_id)  # within cooldown — must be suppressed

    assert len(sent) == 1


def test_verification_notice_sent_after_cooldown():
    doc_id = "NOTICE-COOLDOWN-002"
    email_mod._verification_notice_sent.pop(doc_id, None)

    sent = []

    # Manually set the last-sent time to simulate an already-expired cooldown
    email_mod._verification_notice_sent[doc_id] = (
        time.monotonic() - email_mod._VERIFICATION_NOTICE_COOLDOWN_SECONDS - 1
    )

    with patch.object(email_mod, "_send_email", side_effect=lambda *a, **kw: sent.append(1)):
        _call_notice(doc_id)  # cooldown already expired — should send

    assert len(sent) == 1

    email_mod._verification_notice_sent.pop(doc_id, None)


def test_verification_notice_dict_evicts_oldest_when_cap_hit():
    """When the dict hits _VERIFICATION_NOTICE_MAX_ENTRIES, the oldest entry is evicted."""
    email_mod._verification_notice_sent.clear()

    # Fill to exactly cap entries with old timestamps so they are all eviction candidates
    for i in range(_VERIFICATION_NOTICE_MAX_ENTRIES):
        email_mod._verification_notice_sent[f"CAP-FILLER-{i}"] = 0.0

    assert len(email_mod._verification_notice_sent) == _VERIFICATION_NOTICE_MAX_ENTRIES
    # The key with the minimum value (0.0) that will be evicted
    evict_candidate = min(
        email_mod._verification_notice_sent,
        key=email_mod._verification_notice_sent.__getitem__,
    )
    assert evict_candidate in email_mod._verification_notice_sent

    with patch.object(email_mod, "_send_email"):
        _call_notice("NEW-DOC-CAP-TEST")

    # Dict must not exceed the cap
    assert len(email_mod._verification_notice_sent) <= _VERIFICATION_NOTICE_MAX_ENTRIES
    # New entry must be present
    assert "NEW-DOC-CAP-TEST" in email_mod._verification_notice_sent
    # The oldest must have been evicted
    assert evict_candidate not in email_mod._verification_notice_sent

    email_mod._verification_notice_sent.clear()


def test_bulk_pending_approval_notice_summarizes_batch_and_escapes_html():
    with patch.object(email_mod, "_send_email") as send_email:
        send_bulk_pending_approval_admin_notice(
            institution_name="<script>School</script>",
            to_email="admin@example.test",
            pending_count=2,
            submitted_by_email="registrar@example.test",
            dashboard_url="https://example.test/dashboard/documents/pending?a=1&b=2",
        )

    subject, body = send_email.call_args.args[1:]
    assert "2 new documents" in subject
    assert "<script>" not in body
    assert "&lt;script&gt;School&lt;/script&gt;" in body
    assert "a=1&amp;b=2" in body
