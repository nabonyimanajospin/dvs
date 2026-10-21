"""A background job runs in one copy of the app at a time, so a second container never repeats it."""
import pytest
from sqlalchemy import text

from app.services import scheduler


@pytest.fixture
def real_engine(_db_engine, monkeypatch):
    """The scheduler normally uses the application engine; in unit tests that is a stand-in, so use the real test database."""
    monkeypatch.setattr(scheduler, "engine", _db_engine)
    return _db_engine


def _hold(engine, name):
    connection = engine.connect()
    connection.execute(text("SELECT pg_advisory_lock(:key)"), {"key": scheduler._lock_key(name)})
    connection.commit()
    return connection


def _release(connection, name):
    connection.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": scheduler._lock_key(name)})
    connection.commit()
    connection.close()


def test_the_job_is_skipped_while_another_instance_runs_it_and_runs_again_afterwards(real_engine):
    ran = []
    job = scheduler._single_instance("lock-test-a")(lambda: ran.append(1))

    other_instance = _hold(real_engine, "lock-test-a")
    try:
        job()
        assert ran == []
    finally:
        _release(other_instance, "lock-test-a")

    job()
    job()
    assert ran == [1, 1]  # the lock is released after every run


def test_the_lock_is_released_even_when_the_job_fails(real_engine):
    def explode():
        raise RuntimeError("job failed")

    failing = scheduler._single_instance("lock-test-b")(explode)
    with pytest.raises(RuntimeError):
        failing()

    ran = []
    scheduler._single_instance("lock-test-b")(lambda: ran.append(1))()
    assert ran == [1]


def test_different_jobs_do_not_block_each_other(real_engine):
    ran = []
    other_instance = _hold(real_engine, "lock-test-c")
    try:
        scheduler._single_instance("lock-test-d")(lambda: ran.append("d"))()
    finally:
        _release(other_instance, "lock-test-c")
    assert ran == ["d"]


def test_without_postgresql_the_job_simply_runs():
    ran = []
    scheduler._single_instance("lock-test-e")(lambda: ran.append(1))()  # the unit-test engine is a stand-in
    assert ran == [1]


def test_every_background_job_is_protected():
    for name in ("_job_flush_outbox", "_job_evaluate_trials", "_job_subscription_maintenance",
                 "_job_expire_batches", "_job_expire_delegations", "_job_expire_documents", "_job_audit_check"):
        assert hasattr(getattr(scheduler, name), "__wrapped__"), f"{name} can run twice if a second instance starts"
