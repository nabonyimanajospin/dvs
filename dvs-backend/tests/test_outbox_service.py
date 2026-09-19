"""
Unit test for Q34/P01 Transactional Email Outbox service.
"""

import pytest
from app.services.outbox_service import queue_transactional_email, process_pending_outbox_emails
from app.models.outbox import EmailOutbox


def test_queue_and_process_transactional_email(db):
    """Test queuing an email into outbox and processing pending worker entries."""
    entry = queue_transactional_email(
        db,
        recipient="testoutbox@auca.ac.rw",
        subject="Credential Approved",
        body="<p>Your degree has been approved.</p>",
        metadata={"document_id": "DOC-OUTBOX-001"},
    )
    db.commit()

    assert entry.id is not None
    assert entry.status == "pending"

    processed = process_pending_outbox_emails(db, limit=10)
    assert processed == 1

    db.refresh(entry)
    assert entry.status == "sent"
    assert entry.sent_at is not None
    assert entry.attempts == 1
