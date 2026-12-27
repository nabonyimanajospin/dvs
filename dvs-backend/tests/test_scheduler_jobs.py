"""The background jobs: each does its real work, saves it, and one that fails stops nothing else."""
import logging
from datetime import timedelta

import pytest
from sqlalchemy.orm import Session

from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.role_delegation import RoleDelegation
from app.models.user import User
from app.services import scheduler
from app.services.delegation_service import _now

JOBS = {
    "_job_flush_outbox": "app.services.outbox_service.process_pending_outbox_emails",
    "_job_run_report_schedules": "app.services.report_schedule_service.run_due_schedules",
    "_job_watchdog": "app.services.watchdog.run_watchdog",
    "_job_evaluate_trials": "app.services.trial_service.evaluate_all_institution_trials",
    "_job_subscription_maintenance": "app.services.billing_service.process_subscription_reminders_and_expiry",
    "_job_expire_batches": "app.services.batch_service.maintain_batches_on_startup",
    "_job_expire_delegations": "app.services.delegation_service.expire_due_delegations",
    "_job_expire_documents": "app.services.document_expiry.expire_due_documents",
    "_job_audit_check": "app.services.audit_anchor.check_audit_chain_and_anchor",
}


@pytest.fixture
def sessions(db, monkeypatch):
    """Give each job a session of its own on the test's connection, so everything is rolled back afterwards."""
    monkeypatch.setattr(scheduler, "SessionLocal", lambda: Session(bind=db.connection(), join_transaction_mode="create_savepoint"))
    return db


@pytest.mark.parametrize("name", JOBS)
def test_every_job_runs_on_an_empty_system_without_a_problem(sessions, name, caplog):
    with caplog.at_level(logging.ERROR):
        getattr(scheduler, name)()
    assert [r.message for r in caplog.records if r.levelno >= logging.ERROR] == []


@pytest.mark.parametrize("name, work", JOBS.items())
def test_a_job_that_fails_is_logged_and_does_not_stop_the_scheduler(sessions, monkeypatch, caplog, name, work):
    def broken(*_args, **_kwargs):
        raise RuntimeError("something broke")

    monkeypatch.setattr(work, broken)
    with caplog.at_level(logging.ERROR):
        getattr(scheduler, name)()  # must not raise
    assert any(r.exc_info and "something broke" in str(r.exc_info[1]) for r in caplog.records)


def test_what_a_job_changes_is_saved(sessions):
    db = sessions
    inst = Institution(name="Job College", code="JOBS", official_email="o@jobs.test", status=InstitutionStatus.approved)
    db.add(inst)
    db.flush()
    giver, taker = (User(email=f"{n}@jobs.test", role=r, password_hash="x", institution_id=inst.id) for n, r in
                    (("a", UserRole.institution_admin), ("b", UserRole.registrar)))
    db.add_all([giver, taker])
    db.flush()
    row = RoleDelegation(institution_id=inst.id, grantor_user_id=giver.id, grantee_user_id=taker.id, expires_at=_now() - timedelta(minutes=1))
    db.add(row)
    db.commit()
    scheduler._job_expire_delegations()
    db.refresh(row)
    assert row.revoked_at is not None


def test_the_scheduler_starts_with_every_job_once_and_stops(monkeypatch):
    monkeypatch.setattr(scheduler, "_scheduler", None)
    scheduler.start_scheduler()
    try:
        running = scheduler._scheduler
        assert len(running.get_jobs()) == len(JOBS)
        assert all(job.max_instances == 1 and job.coalesce for job in running.get_jobs())
        scheduler.start_scheduler()  # a second call changes nothing
        assert scheduler._scheduler is running
    finally:
        scheduler.stop_scheduler()
    assert scheduler._scheduler is None and not running.running
