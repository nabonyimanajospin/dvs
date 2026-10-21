"""Institution decision emails go through the outbox, so they are saved with the decision and retried."""
from datetime import datetime, timezone
from uuid import uuid4

import pytest

from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.outbox import EmailOutbox
from app.models.user import User
from app.services import admin_service, email_service


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _actor(db) -> User:
    actor = User(
        id=uuid4(), role=UserRole.super_admin, email=f"root-{uuid4().hex[:6]}@dvs.test",
        password_hash="x", is_active=True, must_change_password=False, password_changed_at=_now(),
    )
    db.add(actor)
    db.flush()
    return actor


def _institution(db, status, name="Mercy <b>College</b>") -> Institution:
    inst = Institution(
        id=uuid4(), name=name, code=uuid4().hex[:6].upper(),
        official_email=f"office-{uuid4().hex[:6]}@mercy.test", status=status,
        terms_agreed_at=_now(), retired_public_keys=[],
    )
    db.add(inst)
    db.flush()
    return inst


def _outbox_for(db, inst_email: str) -> list[EmailOutbox]:
    return db.query(EmailOutbox).filter(EmailOutbox.recipient == inst_email.lower()).all()


def test_suspend_and_reactivate_each_queue_one_email(db):
    actor = _actor(db)
    inst = _institution(db, InstitutionStatus.approved)

    admin_service.suspend_institution(db, inst.id, actor)
    rows = _outbox_for(db, inst.official_email)
    assert [r.payload_metadata["kind"] for r in rows] == ["institution_suspended"]
    assert rows[0].status == "pending"

    admin_service.reactivate_institution(db, inst.id, actor)
    kinds = sorted(r.payload_metadata["kind"] for r in _outbox_for(db, inst.official_email))
    assert kinds == ["institution_reactivated", "institution_suspended"]


def test_reject_queues_an_email_with_the_typed_text_escaped(db):
    actor = _actor(db)
    inst = _institution(db, InstitutionStatus.pending)
    email = inst.official_email

    admin_service.reject_institution(db, inst.id, actor, reason="Missing <script>alert(1)</script> certificate")

    (row,) = _outbox_for(db, email)
    assert row.payload_metadata["kind"] == "institution_rejected"
    assert "<script>" not in row.body and "<b>College" not in row.body
    assert "&lt;script&gt;" in row.body and "Mercy &lt;b&gt;College&lt;/b&gt;" in row.body
    assert db.query(Institution).filter(Institution.id == inst.id).first() is None


def test_request_more_info_queues_an_email(db):
    actor = _actor(db)
    inst = _institution(db, InstitutionStatus.pending, name="Plain College")

    admin_service.request_more_info_institution(db, inst.id, actor, "Please send the licence & the head's ID")

    (row,) = _outbox_for(db, inst.official_email)
    assert row.payload_metadata["kind"] == "institution_more_info"
    assert "licence &amp; the head&#x27;s ID" in row.body


def test_a_rolled_back_decision_leaves_no_email(db):
    actor = _actor(db)
    inst = _institution(db, InstitutionStatus.approved)
    with pytest.raises(Exception):
        # Not suspended, so reactivating is refused before anything is queued.
        admin_service.reactivate_institution(db, inst.id, actor)
    assert _outbox_for(db, inst.official_email) == []


def test_smtp_connection_has_a_timeout(monkeypatch):
    seen = {}

    class FakeSMTP:
        def __init__(self, host, port, timeout=None):
            seen["timeout"] = timeout

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def starttls(self):
            pass

        def login(self, *_):
            pass

        def sendmail(self, *_):
            pass

    monkeypatch.setattr(email_service.settings, "SMTP_HOST", "smtp.test")
    monkeypatch.setattr(email_service.settings, "SMTP_USER", "u")
    monkeypatch.setattr(email_service.settings, "SMTP_PASSWORD", "p")
    monkeypatch.setattr(email_service.smtplib, "SMTP", FakeSMTP)

    email_service._send_email("a@b.test", "Hi", "<p>Hi</p>")

    assert seen["timeout"] == email_service._SMTP_TIMEOUT_SECONDS


def test_background_send_retries_then_succeeds(monkeypatch):
    monkeypatch.setattr(email_service, "_ASYNC_RETRY_DELAYS_SECONDS", (0, 0))
    calls = []

    def flaky():
        calls.append(1)
        if len(calls) < 3:
            raise RuntimeError("mail server busy")

    email_service._run_with_retry(flaky, (), {})
    assert len(calls) == 3


def test_background_send_gives_up_quietly_after_the_last_try(monkeypatch):
    monkeypatch.setattr(email_service, "_ASYNC_RETRY_DELAYS_SECONDS", (0, 0))
    calls = []

    def always_fails():
        calls.append(1)
        raise RuntimeError("down")

    email_service._run_with_retry(always_fails, (), {})  # must not raise into the worker thread
    assert len(calls) == 3


def test_admin_stats_count_pending_and_failed_emails(db):
    from app.api.v1.endpoints.admin import _email_delivery_counts

    before = _email_delivery_counts(db)
    for status in ("pending", "failed", "failed", "sent"):
        db.add(EmailOutbox(recipient="x@y.test", subject="s", body="b", status=status))
    db.flush()

    after = _email_delivery_counts(db)
    assert after["pending"] == before["pending"] + 1
    assert after["failed"] == before["failed"] + 2
