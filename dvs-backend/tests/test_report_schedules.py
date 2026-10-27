"""Scheduled reports: when they are due, who may set them up, and what the email contains (real PostgreSQL)."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog, VerificationLog
from app.models.outbox import EmailOutbox
from app.models.report_schedule import ReportSchedule
from app.models.user import User
from app.services import report_schedule_service as service

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:6]
    mine = Institution(name=f"Schedule College {tag}", code=f"SC{tag[:4].upper()}", official_email=f"sc-{tag}@test.example",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    other = Institution(name=f"Rival College {tag}", code=f"RV{tag[:4].upper()}", official_email=f"rv-{tag}@test.example",
                        status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add_all([mine, other])
    db.flush()
    make = lambda inst, role, prefix: User(email=f"{prefix}-{tag}@test.example", password_hash="x", role=role, institution_id=inst.id, password_changed_at=NOW)
    admin, registrar, rival = make(mine, UserRole.institution_admin, "admin"), make(mine, UserRole.registrar, "reg"), make(other, UserRole.institution_admin, "rival")
    db.add_all([admin, registrar, rival])
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    state = {"user": admin}
    app.dependency_overrides[deps.get_current_user] = lambda: state["user"]
    try:
        yield {"state": state, "admin": admin, "registrar": registrar, "rival": rival, "mine": mine, "other": other}
    finally:
        app.dependency_overrides.clear()


def _api():
    return TestClient(app, raise_server_exceptions=False)


def _create(frequency="weekly", recipients=("board@example.org",)):
    return _api().post("/api/v1/report-schedules", json={"frequency": frequency, "recipients": list(recipients)})


# --- when a report is due -------------------------------------------------------------------------------------

def test_weekly_runs_on_the_next_monday_morning_and_monthly_on_the_first():
    wednesday = datetime(2026, 10, 28, 13, 0)
    assert service.next_run_after("weekly", wednesday) == datetime(2026, 11, 2, 4, 0)  # a Monday
    assert service.next_run_after("monthly", wednesday) == datetime(2026, 11, 1, 4, 0)
    assert service.next_run_after("weekly", datetime(2026, 11, 2, 3, 0)) == datetime(2026, 11, 2, 4, 0)  # later the same Monday
    assert service.next_run_after("weekly", datetime(2026, 11, 2, 4, 0)) == datetime(2026, 11, 9, 4, 0)  # never the same instant
    assert service.next_run_after("monthly", datetime(2026, 12, 15, 9, 0)) == datetime(2027, 1, 1, 4, 0)  # across the year end


def test_a_weekly_report_covers_the_last_full_week_and_a_monthly_one_the_last_full_month():
    run = datetime(2026, 11, 2, 4, 0)
    assert service.period_for("weekly", run) == (datetime(2026, 10, 26), datetime(2026, 11, 2))
    assert service.period_for("monthly", datetime(2026, 11, 1, 4, 0)) == (datetime(2026, 10, 1), datetime(2026, 11, 1))
    assert service.period_for("monthly", datetime(2027, 1, 1, 4, 0)) == (datetime(2026, 12, 1), datetime(2027, 1, 1))


# --- who may set it up and what is accepted -------------------------------------------------------------------

def test_an_administrator_can_create_list_change_and_remove_a_schedule(world):
    created = _create("monthly", ["Board@Example.org ", "ceo@example.org", "board@example.org"])
    assert created.status_code == 200
    schedule = created.json()["data"]
    assert schedule["recipients"] == ["board@example.org", "ceo@example.org"]  # tidied, no duplicates
    assert schedule["frequency"] == "monthly" and schedule["active"] is True

    assert len(_api().get("/api/v1/report-schedules").json()["data"]["schedules"]) == 1
    patched = _api().patch(f"/api/v1/report-schedules/{schedule['id']}", json={"active": False, "recipients": ["only@example.org"]})
    assert patched.json()["data"]["active"] is False and patched.json()["data"]["recipients"] == ["only@example.org"]
    assert _api().delete(f"/api/v1/report-schedules/{schedule['id']}").status_code == 200
    assert _api().get("/api/v1/report-schedules").json()["data"]["schedules"] == []


@pytest.mark.parametrize("payload,reason", [
    ({"frequency": "daily", "recipients": ["a@example.org"]}, "weekly or monthly"),
    ({"frequency": "weekly", "recipients": []}, "at least one"),
    ({"frequency": "weekly", "recipients": ["not-an-email"]}, "not a valid email"),
    ({"frequency": "weekly", "recipients": [f"p{i}@example.org" for i in range(11)]}, "at most 10"),
])
def test_bad_requests_are_refused_with_a_reason_a_person_can_read(world, payload, reason):
    response = _api().post("/api/v1/report-schedules", json=payload)
    assert response.status_code == 400 and reason in response.json()["error"]["message"]


def test_an_institution_cannot_pile_up_schedules(world):
    for _ in range(service.MAX_SCHEDULES_PER_INSTITUTION):
        assert _create().status_code == 200
    assert _create().status_code == 400


def test_only_an_institution_administrator_may_manage_schedules(world):
    world["state"]["user"] = world["registrar"]
    assert _api().get("/api/v1/report-schedules").status_code == 403
    assert _create().status_code == 403


def test_one_institution_cannot_see_or_change_anothers_schedule(world):
    schedule = _create().json()["data"]
    world["state"]["user"] = world["rival"]
    assert _api().get("/api/v1/report-schedules").json()["data"]["schedules"] == []
    assert _api().patch(f"/api/v1/report-schedules/{schedule['id']}", json={"active": False}).status_code == 404
    assert _api().delete(f"/api/v1/report-schedules/{schedule['id']}").status_code == 404
    assert _api().post(f"/api/v1/report-schedules/{schedule['id']}/send-now").status_code == 404


def test_every_change_is_written_to_the_audit_trail(world, db):
    schedule = _create().json()["data"]
    _api().patch(f"/api/v1/report-schedules/{schedule['id']}", json={"active": False})
    _api().delete(f"/api/v1/report-schedules/{schedule['id']}")
    actions = {row.action for row in db.query(AuditLog).filter(AuditLog.target_id == schedule["id"]).all()}
    assert {"report_schedule.created", "report_schedule.updated", "report_schedule.deleted"} <= actions


# --- sending --------------------------------------------------------------------------------------------------

def _outbox(db, schedule_id):
    return [row for row in db.query(EmailOutbox).all() if (row.payload_metadata or {}).get("schedule_id") == schedule_id]


def test_send_now_queues_one_private_email_per_recipient_and_then_cools_down(world, db):
    schedule = _create("weekly", ["a@example.org", "b@example.org"]).json()["data"]
    response = _api().post(f"/api/v1/report-schedules/{schedule['id']}/send-now")
    assert response.status_code == 200 and response.json()["data"]["queued"] == 2
    emails = _outbox(db, schedule["id"])
    assert sorted(row.recipient for row in emails) == ["a@example.org", "b@example.org"]  # separate mails, not a shared To line
    assert _api().post(f"/api/v1/report-schedules/{schedule['id']}/send-now").status_code == 429


def test_the_email_has_totals_only_and_escapes_the_institution_name(world, db):
    world["mine"].name = "Tricky <b>College</b> & Sons"
    holder = Document(public_document_id=f"SC-{uuid.uuid4().hex[:6]}", institution_id=world["mine"].id, holder_name="Aline Secret Holder",
                      document_type="DEG", department="Science", issue_year=2026, status=DocumentStatus.active, qr_code_path="q.png",
                      created_by=world["admin"].id, signature="s", created_at=NOW - timedelta(days=2))
    db.add(holder)
    db.flush()
    db.add(VerificationLog(public_document_id=holder.public_document_id, outcome="TAMPERED", institution_id=world["mine"].id, checked_at=NOW - timedelta(days=2)))
    db.flush()
    schedule = _create().json()["data"]
    _api().post(f"/api/v1/report-schedules/{schedule['id']}/send-now")
    body = _outbox(db, schedule["id"])[0].body
    assert "Aline Secret Holder" not in body and holder.public_document_id not in body  # no personal data
    assert "&lt;b&gt;College&lt;/b&gt; &amp; Sons" in body and "<b>College</b>" not in body
    assert "found an altered file" in body  # a tampered check is called out


# --- the job --------------------------------------------------------------------------------------------------

def test_the_job_sends_what_is_due_moves_it_forward_and_ignores_the_rest(world, db):
    due = service.create_schedule(db, world["mine"].id, world["admin"].id, "weekly", ["due@example.org"])
    later = service.create_schedule(db, world["mine"].id, world["admin"].id, "weekly", ["later@example.org"])
    paused = service.create_schedule(db, world["mine"].id, world["admin"].id, "weekly", ["paused@example.org"])
    due.next_run_at = NOW - timedelta(minutes=5)
    paused.next_run_at, paused.active = NOW - timedelta(minutes=5), False
    later.next_run_at = NOW + timedelta(days=3)
    db.flush()

    assert service.run_due_schedules(db, now=NOW) == 1
    assert [row.recipient for row in _outbox(db, str(due.id))] == ["due@example.org"]
    assert _outbox(db, str(later.id)) == [] and _outbox(db, str(paused.id)) == []
    db.refresh(due)
    assert due.next_run_at > NOW and due.last_run_at == NOW and due.last_result.startswith("Sent to 1")
    assert service.run_due_schedules(db, now=NOW) == 0  # not sent twice


def test_an_institution_that_is_no_longer_active_gets_no_mail(world, db):
    schedule = service.create_schedule(db, world["other"].id, world["rival"].id, "weekly", ["x@example.org"])
    schedule.next_run_at = NOW - timedelta(minutes=1)
    world["other"].status = InstitutionStatus.suspended
    db.flush()
    assert service.run_due_schedules(db, now=NOW) == 0
    assert _outbox(db, str(schedule.id)) == []
    db.refresh(schedule)
    assert "not active" in schedule.last_result and schedule.next_run_at > NOW
