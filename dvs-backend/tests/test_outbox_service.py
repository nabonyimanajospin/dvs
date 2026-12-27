"""
Unit tests for Q34/P01 Transactional Email Outbox service, Scheduler, and File Integrity.
"""

from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
import pytest

from app.models.outbox import EmailOutbox
from app.services.file_integrity import (
    compute_file_digest_and_size,
    sha256_bytes,
    sha256_file,
    verify_file_hash,
)
from app.services.outbox_service import (
    process_pending_outbox_emails,
    queue_transactional_email,
)
from app.services.scheduler import start_scheduler, stop_scheduler


def test_queue_and_process_transactional_email(db, monkeypatch):
    """Test queuing an email into outbox and successfully processing pending entries."""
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
    assert entry.attempts == 0

    monkeypatch.setattr("app.services.outbox_service._send_email", lambda **_: True)  # a mail server that accepts it
    processed = process_pending_outbox_emails(db, limit=10)
    assert processed == 1

    db.refresh(entry)
    assert entry.status == "sent"
    assert entry.sent_at is not None
    assert entry.attempts == 1
    assert entry.next_retry_at is None


def test_outbox_retry_backoff_on_failure(db):
    """Test that email dispatch failure sets exponential backoff next_retry_at."""
    entry = queue_transactional_email(
        db,
        recipient="failtest@auca.ac.rw",
        subject="Retry Test",
        body="<p>Testing failure retry backoff.</p>",
    )
    db.commit()

    # Simulate SMTP connection error
    with patch("app.services.outbox_service._send_email", side_effect=ConnectionError("SMTP timeout")):
        processed = process_pending_outbox_emails(db, limit=10)

    assert processed == 0
    db.refresh(entry)
    assert entry.status == "pending"
    assert entry.attempts == 1
    assert entry.next_retry_at is not None
    assert "SMTP timeout" in (entry.error_message or "")

    # Now verify that another run while next_retry_at is in future does not process it
    processed_again = process_pending_outbox_emails(db, limit=10)
    assert processed_again == 0


def test_outbox_permanent_failure_after_max_attempts(db):
    """Test that an email entry transitions to 'failed' after exhausting max attempts."""
    entry = queue_transactional_email(
        db,
        recipient="fatalfail@auca.ac.rw",
        subject="Fatal Test",
        body="<p>Testing max attempts.</p>",
    )
    entry.attempts = 2  # Already failed twice
    db.commit()

    with patch("app.services.outbox_service._send_email", side_effect=RuntimeError("Permanent rejection")):
        processed = process_pending_outbox_emails(db, limit=10)

    assert processed == 0
    db.refresh(entry)
    assert entry.status == "failed"
    assert entry.attempts == 3
    assert entry.next_retry_at is None
    assert "Permanent rejection" in (entry.error_message or "")


def test_file_integrity_hashing(tmp_path: Path):
    """Verify file integrity service hashing and constant-time verification."""
    data = b"Hello Digital Document Verification System DDVS 2026"
    expected_hex = "2af41dc43bde48475c298ca2475ea64f1c92eef8ea2d01d7b17f72307ba1222d"

    # Test sha256_bytes
    actual_hex = sha256_bytes(data)
    assert actual_hex == expected_hex

    # Test sha256_file
    test_file = tmp_path / "test_doc.pdf"
    test_file.write_bytes(data)
    file_hex = sha256_file(test_file)
    assert file_hex == expected_hex

    # Test verify_file_hash
    assert verify_file_hash(data, expected_hex) is True
    assert verify_file_hash(test_file, expected_hex) is True
    assert verify_file_hash(data, "0000000000000000000000000000000000000000000000000000000000000000") is False

    # Test compute_file_digest_and_size
    digest, size = compute_file_digest_and_size(data)
    assert digest == expected_hex
    assert size == len(data)


def test_scheduler_lifecycle():
    """Verify scheduler starts and stops gracefully without throwing exceptions."""
    start_scheduler()
    # Starting second time should be an idempotent no-op
    start_scheduler()
    stop_scheduler()
