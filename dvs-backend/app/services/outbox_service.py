"""
Q34/P01 — Transactional Outbox Service for Email Notifications.
Ensures email notifications are transactional, persistent, and handled by bounded worker workers.
"""

import logging
from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.models.outbox import EmailOutbox
from app.services.email_service import _send_email

logger = logging.getLogger(__name__)


def queue_transactional_email(
    db: Session,
    recipient: str,
    subject: str,
    body: str,
    metadata: dict | None = None,
) -> EmailOutbox:
    """Queue an email notification in the transactional outbox table."""
    outbox_entry = EmailOutbox(
        recipient=recipient.strip(),
        subject=subject.strip(),
        body=body,
        payload_metadata=metadata or {},
        status="pending",
    )
    db.add(outbox_entry)
    return outbox_entry


def process_pending_outbox_emails(db: Session, limit: int = 50) -> int:
    """
    Worker task: Fetch pending email outbox entries, attempt dispatch,
    and update delivery state atomically.
    """
    entries = (
        db.query(EmailOutbox)
        .filter(EmailOutbox.status == "pending")
        .order_by(EmailOutbox.created_at.asc())
        .limit(limit)
        .all()
    )

    processed_count = 0
    for entry in entries:
        try:
            entry.attempts += 1
            _send_email(to=entry.recipient, subject=entry.subject, body=entry.body)
            entry.status = "sent"
            entry.sent_at = datetime.now(timezone.utc)
            processed_count += 1
        except Exception as exc:
            logger.exception(f"Failed to deliver outbox email id={entry.id}")
            entry.error_message = str(exc)
            if entry.attempts >= 3:
                entry.status = "failed"
        db.commit()

    return processed_count
