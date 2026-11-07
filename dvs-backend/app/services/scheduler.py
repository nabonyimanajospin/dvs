"""
Q34/P01 — Background Scheduler (APScheduler).

Runs periodic tasks that keep the system healthy and reliable:

  1. Outbox worker       — every 30 s  — flushes pending emails from the
                                         email_outbox table, with retry logic.
  2. Trial evaluator     — every 1 h   — checks trial expiry / quota thresholds
                                         and transitions institution billing states.
  3. Subscription cron   — every 6 h   — sends billing reminders and processes
                                         subscription renewals/expirations.
  4. Document expiry     — every 15 m  — marks documents past their end date as expired.

Design decisions
----------------
- Uses APScheduler's BackgroundScheduler (thread-based) rather than AsyncScheduler
  because all service functions are synchronous SQLAlchemy code.  There is no
  blocking async event-loop risk.
- Each job gets its OWN database session so that a crash in one job cannot
  roll back work from another job.
- max_instances=1 on every job prevents pile-up if a single run takes longer
  than the interval (e.g. during a large email batch with SMTP retries).
- coalesce=True: if the scheduler was paused and misfire_grace_time is exceeded,
  the missed run fires once (not N times) on recovery.
- Errors inside jobs are caught + logged; they NEVER propagate to the scheduler
  loop so one bad job never kills all other jobs.

Usage
-----
Import ``start_scheduler`` and ``stop_scheduler`` and call them from the
FastAPI ``lifespan`` context manager in ``app/main.py``.
"""

from __future__ import annotations

import functools
import hashlib
import logging
from contextlib import contextmanager

try:
    from apscheduler.schedulers.background import BackgroundScheduler
    from apscheduler.triggers.cron import CronTrigger
    from apscheduler.triggers.interval import IntervalTrigger
    _APSCHEDULER_AVAILABLE = True
except ImportError:
    BackgroundScheduler = None  # type: ignore[assignment,misc]
    IntervalTrigger = None  # type: ignore[assignment,misc]
    CronTrigger = None  # type: ignore[assignment,misc]
    _APSCHEDULER_AVAILABLE = False

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import SessionLocal, engine

logger = logging.getLogger(__name__)

_scheduler: BackgroundScheduler | None = None


# ---------------------------------------------------------------------------
# Session context helper
# ---------------------------------------------------------------------------

@contextmanager
def _job_session():
    """Yield a fresh DB session and commit/rollback + close when done."""
    db: Session = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        db.rollback()
        raise
    finally:
        db.close()


# ---------------------------------------------------------------------------
# One run at a time across every copy of the app
# ---------------------------------------------------------------------------
# The scheduler lives inside the web process, so a second backend container (or a restart that overlaps the old
# one) would run every job twice: reminder emails twice, trial states evaluated twice. Each job therefore takes a
# named PostgreSQL advisory lock for the length of its run; a copy that finds it taken skips that run.
# The lock is tied to a database connection, so it is released if the process dies. Without PostgreSQL (the
# stand-in used by some unit tests) there is nothing to coordinate and the job simply runs.

def _lock_key(name: str) -> int:
    return int.from_bytes(hashlib.sha256(f"ddvs-job:{name}".encode()).digest()[:8], "big", signed=True)


@contextmanager
def _cluster_lock(name: str):
    """Yield True when this process holds the lock called ``name``, False when another copy of the app does."""
    if getattr(engine.dialect, "name", None) != "postgresql":
        yield True
        return
    key = _lock_key(name)
    connection = engine.connect()
    try:
        acquired = bool(connection.execute(text("SELECT pg_try_advisory_lock(:key)"), {"key": key}).scalar())
        connection.commit()  # a session-level advisory lock survives the commit
        try:
            yield acquired
        finally:
            if acquired:
                connection.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": key})
                connection.commit()
    finally:
        connection.close()


def _single_instance(name: str):
    """Run the decorated job only if no other copy of the app is already running the job called ``name``."""

    def decorate(job):
        @functools.wraps(job)
        def run() -> None:
            with _cluster_lock(name) as mine:
                if not mine:
                    logger.info("Job %s is already running in another instance; skipping this run", name)
                    return
                job()

        return run

    return decorate


# ---------------------------------------------------------------------------
# Job functions
# ---------------------------------------------------------------------------

@_single_instance("outbox_flush")
def _job_flush_outbox() -> None:
    """Flush pending outbox emails (30-second heartbeat)."""
    try:
        from app.services.outbox_service import process_pending_outbox_emails
        with _job_session() as db:
            count = process_pending_outbox_emails(db, limit=50)
            if count:
                logger.info("Outbox worker: dispatched %d email(s)", count)
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        logger.exception("Outbox worker job failed — will retry on next tick")


@_single_instance("report_schedules_run")
def _job_run_report_schedules() -> None:
    """Email the scheduled reports that are due (every 30 minutes)."""
    try:
        from app.services.report_schedule_service import run_due_schedules
        with _job_session() as db:
            sent = run_due_schedules(db)
            if sent:
                logger.info("Scheduled reports: queued %d report(s)", sent)
    except Exception as e:
        logger.exception("Scheduled reports job failed - will retry on the next run: %s", e)


@_single_instance("watchdog")
def _job_watchdog() -> None:
    """Look for problems and alert a person (every 5 minutes)."""
    try:
        from app.services.watchdog import run_watchdog
        with _job_session() as db:
            summary = run_watchdog(db)
            if summary["new"] or summary["recovered"]:
                logger.warning("Watchdog: %s", summary)
    except Exception as e:
        logger.exception("Watchdog job failed - it will try again on the next run: %s", e)


@_single_instance("trial_evaluate")
def _job_evaluate_trials() -> None:
    """Evaluate trial states for all institutions (hourly)."""
    try:
        from app.services.trial_service import evaluate_all_institution_trials
        with _job_session() as db:
            evaluate_all_institution_trials(db)
            logger.debug("Trial evaluator job completed")
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        logger.exception("Trial evaluator job failed")


@_single_instance("subscription_maintenance")
def _job_subscription_maintenance() -> None:
    """Send billing reminders and process subscription renewals (every 6 hours)."""
    try:
        from app.services.billing_service import (
            process_subscription_reminders_and_expiry,
        )
        with _job_session() as db:
            process_subscription_reminders_and_expiry(db)
            logger.debug("Subscription maintenance job completed")
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        logger.exception("Subscription maintenance job failed")


@_single_instance("batch_expire")
def _job_expire_batches() -> None:
    """Expire saved certificate drafts and delete their unregistered files."""
    try:
        from app.services.batch_service import maintain_batches_on_startup

        with _job_session() as db:
            maintain_batches_on_startup(db)
    except Exception:
        logger.exception("Batch expiry job failed")


@_single_instance("delegation_expire")
def _job_expire_delegations() -> None:
    """Revoke past-due temporary admin delegations (hourly)."""
    try:
        from app.services.delegation_service import expire_due_delegations
        with _job_session() as db:
            count = expire_due_delegations(db)
            if count:
                db.commit()
                logger.info("Expired %d role delegation(s)", count)
            else:
                logger.debug("Delegation expiry job: nothing due")
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        logger.exception("Delegation expiry job failed")


@_single_instance("document_expire")
def _job_expire_documents() -> None:
    """Mark documents past their end date as expired (every 15 minutes)."""
    try:
        from app.services.document_expiry import expire_due_documents

        with _job_session() as db:
            expire_due_documents(db)
    except Exception as e:
        logger.exception("Document expiry job failed: %s", e)


@_single_instance("audit_check")
def _job_audit_check() -> None:
    """Verify the audit chain, compare it with yesterday's anchor, record a new one, and check that every signed
    document has a matching issuance entry (daily)."""
    try:
        from app.services.audit_anchor import check_audit_chain_and_anchor
        from app.services.document_register import check_document_register

        with _job_session() as db:
            outcome = check_audit_chain_and_anchor(db)
            logger.info("Audit check: %s (%d entries)", "clean" if outcome["ok"] else "PROBLEM FOUND", outcome["entries"])
            register = check_document_register(db)
            logger.info("Document register check: %s (%d signed)", "clean" if register["ok"] else "PROBLEM FOUND", register["checked"])
    except Exception:
        logger.exception("Audit check job failed")


# ---------------------------------------------------------------------------
# Lifecycle
# ---------------------------------------------------------------------------

def start_scheduler() -> None:
    """Create and start the background scheduler.

    Safe to call multiple times — if the scheduler is already running, the
    call is a no-op.
    """
    global _scheduler
    if not _APSCHEDULER_AVAILABLE:
        logger.warning(
            "APScheduler is not installed. Background periodic tasks (outbox, trial evaluation) "
            "are disabled. Run 'pip install apscheduler>=3.10.4' to enable them."
        )
        return

    if _scheduler is not None and _scheduler.running:
        logger.debug("Scheduler already running — skipping start")
        return

    _scheduler = BackgroundScheduler(
        job_defaults={
            "coalesce": True,
            "max_instances": 1,
            "misfire_grace_time": 60,  # allow up to 60 s late before skipping
        },
        timezone="UTC",
    )

    # 1. Email outbox — every 30 seconds
    _scheduler.add_job(
        _job_flush_outbox,
        trigger=IntervalTrigger(seconds=30),
        id="outbox_flush",
        name="Email Outbox Flush",
        replace_existing=True,
    )

    _scheduler.add_job(
        _job_run_report_schedules,
        trigger=IntervalTrigger(minutes=30),
        id="report_schedules_run",
        name="Scheduled Reports",
        replace_existing=True,
    )

    _scheduler.add_job(
        _job_watchdog,
        trigger=IntervalTrigger(minutes=5),
        id="watchdog",
        name="Watchdog",
        replace_existing=True,
    )

    # 2. Trial evaluation — every 1 hour
    _scheduler.add_job(
        _job_evaluate_trials,
        trigger=IntervalTrigger(hours=1),
        id="trial_evaluate",
        name="Trial State Evaluator",
        replace_existing=True,
    )

    # 3. Subscription maintenance — every 6 hours
    _scheduler.add_job(
        _job_subscription_maintenance,
        trigger=IntervalTrigger(hours=6),
        id="subscription_maintenance",
        name="Subscription Maintenance",
        replace_existing=True,
    )

    # 4. Saved batch drafts — every 1 hour
    _scheduler.add_job(
        _job_expire_batches,
        trigger=IntervalTrigger(hours=1),
        id="batch_expire",
        name="Certificate Batch Expiry",
        replace_existing=True,
    )

    # 5. Role delegation expiry — every 1 hour
    _scheduler.add_job(
        _job_expire_delegations,
        trigger=IntervalTrigger(hours=1),
        id="delegation_expire",
        name="Role Delegation Expiry",
        replace_existing=True,
    )

    # 6. Documents past their end date — every 15 minutes
    _scheduler.add_job(
        _job_expire_documents,
        trigger=IntervalTrigger(minutes=15),
        id="document_expire",
        name="Document Expiry",
        replace_existing=True,
    )

    # 7. Audit trail check and anchor — daily at 02:00 UTC (04:00 in Kigali)
    _scheduler.add_job(
        _job_audit_check,
        trigger=CronTrigger(hour=2, minute=0, timezone="UTC"),
        id="audit_check",
        name="Audit Trail Check",
        replace_existing=True,
    )

    _scheduler.start()
    logger.info(
        "Background scheduler started — jobs: %s",
        [j.id for j in _scheduler.get_jobs()],
    )


def stop_scheduler() -> None:
    """Gracefully shut down the scheduler, waiting for running jobs to finish."""
    global _scheduler
    if _scheduler is not None and _scheduler.running:
        _scheduler.shutdown(wait=True)
        logger.info("Background scheduler stopped")
    _scheduler = None
