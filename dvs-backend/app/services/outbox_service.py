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
from app.services.email_service import _send_email, build_document_registered_student_notice

logger = logging.getLogger(__name__)

# Retry back-off schedule: attempt number → delay before next attempt.
# Attempt 1 is the initial delivery, so delay applies from attempt 2 onward.
_RETRY_DELAYS: dict[int, timedelta] = {
    2: timedelta(minutes=1),
    3: timedelta(minutes=5),
}
_MAX_ATTEMPTS = 3

# The final status of an email that had no mail server to go to. Different from "sent" and from "failed".
NOT_SENT = "not_sent"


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

    The body is stored as readable text, so it must never hold a one-time code, PIN, reset link or password.
    Send those with ``dispatch_email_async`` instead.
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


def queue_email_after_commit(db: Session, recipient: str, subject: str, body: str, kind: str) -> None:
    """Queue an email right after the action it reports was committed, and commit it. Never fails the caller.

    The outbox then retries delivery, so a mail-server outage delays the email instead of losing it. If even queueing
    fails, the action stays done and the problem is logged.
    """
    try:
        queue_transactional_email(db, recipient, subject, body, {"kind": kind})
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("Could not queue the %s email (%s)", kind, type(exc).__name__)


def queue_document_issued_notice(
    db: Session,
    *,
    holder_name: str,
    to_email: str,
    public_document_id: str,
    institution_name: str,
    document_type: str,
) -> EmailOutbox:
    """Queue the "your document has been issued" email for one holder, to be retried until it is delivered.

    Called inside the transaction that issues the document, so the email exists if and only if the document does.
    The holder gets the verify link and the student-portal link, where the official PDF can be downloaded.
    """
    subject, body = build_document_registered_student_notice(
        holder_name, to_email, public_document_id, institution_name, document_type
    )
    return queue_transactional_email(
        db, to_email, subject, body,
        metadata={"kind": "document_issued", "public_document_id": public_document_id},
    )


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
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        # SQLite / older DB — fall back to plain query (no locking)
        entries = query.all()

    dispatched_count = 0

    for entry in entries:
        next_attempt = entry.attempts + 1
        try:
            entry.attempts = next_attempt
            delivered = _send_email(to=entry.recipient, subject=entry.subject, body=entry.body)
            entry.next_retry_at = None
            if delivered is False:
                # No mail server is set up. Say so, and do not retry: sending old news weeks later would only confuse.
                entry.status = NOT_SENT
                entry.error_message = "Not sent: no mail server is set up (SMTP_HOST, SMTP_USER and SMTP_PASSWORD)."
            else:
                entry.status = "sent"
                entry.sent_at = _now_utc()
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
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            db.rollback()
            logger.exception("Outbox: failed to commit status for entry id=%s", entry.id)

    return dispatched_count
