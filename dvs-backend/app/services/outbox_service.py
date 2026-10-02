"""
Q34/P01 — Transactional Outbox Service for Email Notifications.

Ensures email notifications are transactional, persistent, and dispatched by a
bounded background worker with exponential back-off retry logic.

Retry schedule (attempt → delay before next try):
  Attempt 1 (initial): immediate
  Attempt 2: 1 minute
  Attempt 3: 5 minutes
  After 3 attempts: status → "failed" (no further retries)

The ``process_pending_outbox_emails`` function uses SELECT ... FOR UPDATE SKIP LOCKED
so concurrent worker runs (e.g., two overlapping APScheduler ticks) never double-
deliver the same email.  The SKIP LOCKED clause silently bypasses rows that are
already locked by another worker.
"""

import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.models.outbox import EmailOutbox
from app.services.email_service import _send_email

logger = logging.getLogger(__name__)

# Retry back-off schedule: attempt number → delay before next attempt.
# Attempt 1 is the initial delivery, so delay applies from attempt 2 onward.
_RETRY_DELAYS: dict[int, timedelta] = {
    2: timedelta(minutes=1),
    3: timedelta(minutes=5),
}
_MAX_ATTEMPTS = 3


def _now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)  # store naive UTC (matches DB)


def queue_transactional_email(
    db: Session,
    recipient: str,
    subject: str,
    body: str,
    metadata: dict | None = None,
) -> EmailOutbox:
    """Queue an email notification in the transactional outbox table.

    Must be called within an open DB transaction — the outbox row is committed
    atomically with the business operation that triggered it, so no email is
    ever lost due to a subsequent rollback.
    """
    outbox_entry = EmailOutbox(
        recipient=recipient.strip().lower(),
        subject=subject.strip(),
        body=body,
        payload_metadata=metadata or {},
        status="pending",
        attempts=0,
        next_retry_at=None,  # Ready immediately
    )
    db.add(outbox_entry)
    return outbox_entry


def process_pending_outbox_emails(db: Session, limit: int = 50) -> int:
    """
    Worker task: claim and dispatch pending outbox emails with retry back-off.

    Uses SELECT … FOR UPDATE SKIP LOCKED so concurrent workers (or overlapping
    APScheduler ticks) never double-deliver or block on each other.

    Returns the number of emails successfully dispatched this run.
    """
    now = _now_utc()

    # Build the base query: only rows that are due for delivery right now.
    query = (
        db.query(EmailOutbox)
        .filter(
            EmailOutbox.status == "pending",
            # Either no retry delay set (fresh entry) or the delay has elapsed
            (EmailOutbox.next_retry_at == None) | (EmailOutbox.next_retry_at <= now),  # noqa: E711
        )
        .order_by(EmailOutbox.created_at.asc())
        .limit(limit)
    )

    # Use FOR UPDATE SKIP LOCKED when the DB supports it (PostgreSQL does).
    # Falls back gracefully on SQLite (used in tests) which ignores FOR UPDATE.
    try:
        entries = query.with_for_update(skip_locked=True).all()
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        # SQLite / older DB — fall back to plain query (no locking)
        entries = query.all()

    dispatched_count = 0

    for entry in entries:
        next_attempt = entry.attempts + 1
        try:
            entry.attempts = next_attempt
            _send_email(to=entry.recipient, subject=entry.subject, body=entry.body)
            entry.status = "sent"
            entry.sent_at = _now_utc()
            entry.next_retry_at = None
            dispatched_count += 1
            logger.info("Outbox: sent email id=%s to=%s", entry.id, entry.recipient)
        except Exception as exc:
            logger.warning(
                "Outbox: failed to deliver id=%s (attempt %d/%d): %s",
                entry.id, next_attempt, _MAX_ATTEMPTS, exc,
            )
            entry.error_message = str(exc)[:2000]  # cap column size

            if next_attempt >= _MAX_ATTEMPTS:
                # Exhausted all retries — mark permanently failed
                entry.status = "failed"
                entry.next_retry_at = None
                logger.error(
                    "Outbox: email id=%s permanently failed after %d attempts",
                    entry.id, next_attempt,
                )
            else:
                # Schedule the next retry after the appropriate back-off delay
                delay = _RETRY_DELAYS.get(next_attempt + 1, timedelta(minutes=5))
                entry.next_retry_at = _now_utc() + delay

        # Commit per-entry so a crash mid-batch doesn't lose progress on already-sent emails
        try:
            db.commit()
        except Exception as e:
            import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
            db.rollback()
            logger.exception("Outbox: failed to commit status for entry id=%s", entry.id)

    return dispatched_count
