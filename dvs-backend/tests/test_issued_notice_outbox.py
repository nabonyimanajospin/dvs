"""The holder's "your document has been issued" email survives a failed send."""
from app.models.outbox import EmailOutbox
from app.services import outbox_service
from app.services.outbox_service import process_pending_outbox_emails, queue_document_issued_notice


def _queue(db, **extra):
    return queue_document_issued_notice(
        db, holder_name=extra.get("holder_name", "Aline Mukamana"), to_email="Aline@Example.com",
        public_document_id="KLI-CRT-2026-0001", institution_name="Kigali Learning Institute", document_type="CRT",
    )


def test_the_notice_is_queued_with_the_verify_and_portal_links(db):
    entry = _queue(db)
    db.flush()
    assert entry.status == "pending" and entry.recipient == "aline@example.com"
    assert "KLI-CRT-2026-0001" in entry.subject
    assert "/verify/KLI-CRT-2026-0001" in entry.body and "/student/login" in entry.body
    assert entry.payload_metadata == {"kind": "document_issued", "public_document_id": "KLI-CRT-2026-0001"}


def test_names_in_the_queued_email_are_text_not_markup(db):
    entry = _queue(db, holder_name="<script>alert(1)</script> Alice")
    assert "<script>" not in entry.body and "&lt;script&gt;" in entry.body


def test_a_failed_send_is_kept_and_delivered_on_the_next_attempt(db, monkeypatch):
    entry = _queue(db)
    db.flush()
    calls = {"count": 0}

    def flaky(to, subject, body):
        calls["count"] += 1
        if calls["count"] == 1:
            raise RuntimeError("mail server unavailable")

    monkeypatch.setattr(outbox_service, "_send_email", flaky)

    assert process_pending_outbox_emails(db) == 0  # the first attempt fails
    db.refresh(entry)
    assert entry.status == "pending" and entry.attempts == 1 and entry.next_retry_at is not None

    entry.next_retry_at = None  # the waiting time has passed
    db.flush()
    assert process_pending_outbox_emails(db) == 1
    db.refresh(entry)
    assert entry.status == "sent" and entry.attempts == 2 and calls["count"] == 2
    assert db.query(EmailOutbox).filter_by(status="sent").count() >= 1
