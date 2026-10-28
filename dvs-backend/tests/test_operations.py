"""Operations: the watchdog, maintenance mode, the backup heartbeat and the System routes (real PostgreSQL)."""
import smtplib  # noqa: F401 - used inside the failure expressions of the mail test
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.core.config import settings
from app.main import app
from app.models.enums import UserRole
from app.models.logs import AuditLog
from app.models.outbox import EmailOutbox
from app.models.user import User
from app.services import maintenance, watchdog
from app.services import system_settings as store

NOW = datetime.now(timezone.utc).replace(tzinfo=None)
OK = {"app": "ok", "database": "ok", "storage": "ok", "object_store": "ok", "redis": "ok"}


def _find(db, **kwargs):
    kwargs.setdefault("checks", OK)
    kwargs.setdefault("production", False)
    kwargs.setdefault("disk_free_ratio", 0.5)
    return {p.code: p for p in watchdog.find_problems(db, now=NOW, **kwargs)}


def _alerts(db):
    return [row for row in db.query(EmailOutbox).all() if (row.payload_metadata or {}).get("kind") == "watchdog_alert"]


@pytest.fixture(autouse=True)
def _quiet(monkeypatch):
    monkeypatch.setattr(watchdog, "_post_webhook", lambda subject, text: False)
    maintenance.reset_cache()
    yield
    maintenance.reset_cache()


# --- finding problems ---------------------------------------------------------------------------------------

def test_a_healthy_system_has_no_problems(db):
    assert _find(db) == {}


def test_a_broken_dependency_is_reported_with_what_to_do_first(db):
    problems = _find(db, checks={**OK, "object_store": "error", "storage": "error"})
    assert problems["object_store"].severity == "critical" and problems["storage"].severity == "critical"
    assert "bucket" in problems["object_store"].action.lower()


def test_redis_down_is_critical_only_in_production(db):
    down = {**OK, "redis": "error"}
    assert _find(db, checks=down)["redis"].severity == "warning"
    assert _find(db, checks=down, production=True)["redis"].severity == "critical"


def test_backups_are_judged_only_in_production_and_by_age(db):
    assert "backup_stale" not in _find(db)  # development: nobody runs the nightly backup
    store.set_setting(db, store.BACKUP, {"last_success_at": (NOW - timedelta(hours=3)).isoformat()})
    assert _find(db, production=True) == {}
    store.set_setting(db, store.BACKUP, {"last_success_at": (NOW - timedelta(hours=40)).isoformat()})
    stale = _find(db, production=True)["backup_stale"]
    assert stale.severity == "critical" and "40 hours" in stale.title


def test_no_backup_ever_is_forgiven_for_two_days_then_critical(db):
    store.set_setting(db, store.WATCHDOG, {"first_run": (NOW - timedelta(hours=10)).isoformat()})
    assert "backup_missing" not in _find(db, production=True)
    store.set_setting(db, store.WATCHDOG, {"first_run": (NOW - timedelta(hours=60)).isoformat()})
    assert _find(db, production=True)["backup_missing"].severity == "critical"


def test_emails_that_cannot_leave_are_noticed(db):
    db.add(EmailOutbox(recipient="a@example.org", subject="s", body="b", status="pending", created_at=NOW - timedelta(minutes=45)))
    db.flush()
    assert "30 minutes" not in _find(db)["email_stuck"].title and "1 email" in _find(db)["email_stuck"].title


def test_a_nearly_full_disk_warns_then_turns_critical(db):
    assert "disk_low" not in _find(db, disk_free_ratio=0.2)
    assert _find(db, disk_free_ratio=0.08)["disk_low"].severity == "warning"
    assert _find(db, disk_free_ratio=0.03)["disk_low"].severity == "critical"


# --- telling a person, without flooding them -----------------------------------------------------------------

def test_a_problem_is_announced_once_reminded_later_and_announced_again_when_fixed(db):
    problem = [watchdog.Problem("redis", watchdog.CRITICAL, "Redis is not answering.", "Check redis.")]

    assert watchdog.reconcile(db, problem, now=NOW)["new"] == 1
    assert len(_alerts(db)) == 1 and "ALERT" in _alerts(db)[0].subject

    assert watchdog.reconcile(db, problem, now=NOW + timedelta(minutes=5)) == {"new": 0, "reminded": 0, "recovered": 0, "open": 1}
    assert len(_alerts(db)) == 1  # nothing new to say

    assert watchdog.reconcile(db, problem, now=NOW + timedelta(hours=7))["reminded"] == 1
    assert len(_alerts(db)) == 2 and "ALERT" in _alerts(db)[1].subject

    assert watchdog.reconcile(db, [], now=NOW + timedelta(hours=8))["recovered"] == 1
    assert len(_alerts(db)) == 3 and "Fixed" in _alerts(db)[2].subject
    assert watchdog.current_status(db)["problems"] == []


def test_a_warning_is_only_reminded_after_a_day(db):
    problem = [watchdog.Problem("disk_low", watchdog.WARNING, "Disk 92% full.", "Free space.")]
    watchdog.reconcile(db, problem, now=NOW)
    assert watchdog.reconcile(db, problem, now=NOW + timedelta(hours=12))["reminded"] == 0
    assert watchdog.reconcile(db, problem, now=NOW + timedelta(hours=25))["reminded"] == 1


def test_alerts_go_to_the_configured_people_and_the_webhook(db, monkeypatch):
    sent = []
    monkeypatch.setattr(watchdog, "_post_webhook", lambda subject, text: sent.append(subject) or True)
    monkeypatch.setattr(settings, "ALERT_EMAIL", "ops@example.org, boss@example.org")
    watchdog.reconcile(db, [watchdog.Problem("redis", watchdog.CRITICAL, "Redis is not answering.", "Check.")], now=NOW)
    assert sorted(row.recipient for row in _alerts(db)) == ["boss@example.org", "ops@example.org"]
    assert len(sent) == 1 and "Redis" in sent[0]


def test_alert_text_cannot_inject_markup(db):
    watchdog.reconcile(db, [watchdog.Problem("x", watchdog.WARNING, "<script>alert(1)</script>", "<b>do</b>")], now=NOW)
    body = _alerts(db)[0].body
    assert "<script>" not in body and "&lt;script&gt;" in body


def test_a_full_pass_remembers_when_it_last_looked(db):
    summary = watchdog.run_watchdog(db, now=NOW)
    assert set(summary) == {"new", "reminded", "recovered", "open"}
    assert watchdog.current_status(db)["last_run_at"] is not None


# --- maintenance mode ---------------------------------------------------------------------------------------

class _KeepOpen:
    """Hands the test's session to code that closes the session it was given."""

    def __init__(self, session):
        self._session = session

    def __getattr__(self, name):
        return getattr(self._session, name)

    def close(self):
        return None


def test_what_is_paused_and_what_keeps_working():
    assert maintenance.is_paused("POST", "/documents")
    assert maintenance.is_paused("DELETE", "/report-schedules/abc")
    assert maintenance.is_paused("POST", "/student-portal/otp/verify")
    for method, path in (("GET", "/documents"), ("POST", "/verification/verify-file"), ("POST", "/auth/login"),
                         ("POST", "/admin/system/maintenance"), ("POST", "/webhooks/stripe"), ("POST", "/ops/backup-heartbeat")):
        assert not maintenance.is_paused(method, path), (method, path)


def test_maintenance_blocks_changes_with_a_clear_503_and_leaves_reading_open(db, monkeypatch):
    monkeypatch.setattr(maintenance, "SessionLocal", lambda: _KeepOpen(db))
    app.dependency_overrides[deps.get_db] = lambda: db
    maintenance.set_state(db, True, "Back at 14:00 for a short update.", None)
    db.flush()
    client = TestClient(app, raise_server_exceptions=False)

    blocked = client.post("/api/v1/documents", json={})
    assert blocked.status_code == 503 and blocked.headers["retry-after"] == "300"
    assert blocked.json()["error"]["code"] == "MAINTENANCE" and "Back at 14:00" in blocked.json()["error"]["message"]

    assert client.post("/api/v1/auth/login", json={"email": "x@example.org", "password": "x"}).status_code != 503
    assert client.get("/api/v1/verification/NOPE-1").status_code == 200  # the public can still check documents
    status = client.get("/api/v1/system/status").json()["data"]["maintenance"]
    assert status["enabled"] is True and "Back at 14:00" in status["message"]
    app.dependency_overrides.clear()


def test_when_maintenance_ends_changes_work_again(db, monkeypatch):
    monkeypatch.setattr(maintenance, "SessionLocal", lambda: _KeepOpen(db))
    maintenance.set_state(db, True, "", None)
    maintenance.set_state(db, False, "", None)
    db.flush()
    client = TestClient(app, raise_server_exceptions=False)
    assert client.post("/api/v1/documents", json={}).status_code in (401, 403)  # refused for no sign-in, not for maintenance
    assert client.get("/api/v1/system/status").json()["data"]["maintenance"] == {"enabled": False, "message": ""}


def test_a_database_problem_never_locks_everyone_out(monkeypatch):
    def broken():
        raise RuntimeError("database down")

    monkeypatch.setattr(maintenance, "SessionLocal", broken)
    maintenance.reset_cache()
    assert maintenance.get_state()["enabled"] is False


# --- the backup heartbeat and the System routes --------------------------------------------------------------

@pytest.fixture
def api(db, monkeypatch):
    monkeypatch.setattr(maintenance, "SessionLocal", lambda: _KeepOpen(db))
    app.dependency_overrides[deps.get_db] = lambda: db
    state = {"user": None}
    app.dependency_overrides[deps.get_current_user] = lambda: state["user"]
    try:
        yield TestClient(app, raise_server_exceptions=False), state
    finally:
        app.dependency_overrides.clear()


def _user(db, role):
    user = User(email=f"{role.value}-{uuid.uuid4().hex[:6]}@test.example", password_hash="x", role=role, password_changed_at=NOW)
    db.add(user)
    db.flush()
    return user


def test_the_heartbeat_needs_the_operations_token(api, monkeypatch):
    client, _ = api
    monkeypatch.setattr(settings, "METRICS_TOKEN", "")
    assert client.post("/api/v1/ops/backup-heartbeat", json={}).status_code == 403  # switched off, not open
    monkeypatch.setattr(settings, "METRICS_TOKEN", "s3cret-token-value")
    assert client.post("/api/v1/ops/backup-heartbeat", json={}).status_code == 401
    assert client.post("/api/v1/ops/backup-heartbeat", json={}, headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_a_reported_backup_shows_on_the_system_screen_and_goes_stale(api, db, monkeypatch):
    client, state = api
    state["user"] = _user(db, UserRole.super_admin)
    monkeypatch.setattr(settings, "METRICS_TOKEN", "s3cret-token-value")
    assert client.get("/api/v1/admin/system").json()["data"]["backup"]["state"] == "never"

    ok = client.post("/api/v1/ops/backup-heartbeat", json={"stamp": "20261027T020000Z", "size_bytes": 1234},
                     headers={"Authorization": "Bearer s3cret-token-value"})
    assert ok.status_code == 200
    backup = client.get("/api/v1/admin/system").json()["data"]["backup"]
    assert backup["state"] == "ok" and backup["stamp"] == "20261027T020000Z" and backup["age_hours"] < 1

    store.set_setting(db, store.BACKUP, {"last_success_at": (NOW - timedelta(hours=30)).isoformat()})
    assert client.get("/api/v1/admin/system").json()["data"]["backup"]["state"] == "stale"


def test_the_system_screen_shows_health_integrations_and_policy_but_no_secrets(api, db, monkeypatch):
    client, state = api
    state["user"] = _user(db, UserRole.super_admin)
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "very-secret-smtp-password")
    monkeypatch.setattr(settings, "STRIPE_SECRET_KEY", "sk_test_very_secret")
    response = client.get("/api/v1/admin/system")
    assert response.status_code == 200
    data = response.json()["data"]
    assert {"health", "watchdog", "maintenance", "backup", "integrations", "security_policy", "app"} <= set(data)
    assert any(item["name"] == "Email (SMTP)" for item in data["integrations"])
    assert "very-secret-smtp-password" not in response.text and "sk_test_very_secret" not in response.text


def test_only_the_platform_administrator_reaches_the_system_routes(api, db):
    client, state = api
    state["user"] = _user(db, UserRole.institution_admin)
    assert client.get("/api/v1/admin/system").status_code == 403
    assert client.post("/api/v1/admin/system/maintenance", json={"enabled": True}).status_code == 403
    assert client.post("/api/v1/admin/system/checks/run").status_code == 403


def test_switching_maintenance_on_and_off_is_audited(api, db):
    client, state = api
    admin = _user(db, UserRole.super_admin)
    state["user"] = admin
    assert client.post("/api/v1/admin/system/maintenance", json={"enabled": True, "message": "Updating."}).json()["data"]["enabled"] is True
    assert client.post("/api/v1/admin/system/maintenance", json={"enabled": False}).json()["data"]["enabled"] is False
    actions = [row.action for row in db.query(AuditLog).filter(AuditLog.actor_user_id == admin.id).order_by(AuditLog.id).all()]
    assert actions == ["system.maintenance_on", "system.maintenance_off"]


def test_run_checks_now_returns_the_current_picture(api, db):
    client, state = api
    state["user"] = _user(db, UserRole.super_admin)
    body = client.post("/api/v1/admin/system/checks/run").json()["data"]
    assert set(body["summary"]) == {"new", "reminded", "recovered", "open"} and "problems" in body["watchdog"]


# --- the test email -----------------------------------------------------------------------------------------

@pytest.fixture
def mail(api, db, monkeypatch):
    from app.api.v1.endpoints import system_admin
    from app.services import email_service

    client, state, *_ = api
    state["user"] = _user(db, UserRole.super_admin)
    monkeypatch.setattr(system_admin, "_last_test_email", {})
    sent = []
    monkeypatch.setattr(email_service, "_send_email", lambda to, subject, body: sent.append((to, subject)))
    return client, state, sent, email_service


def test_a_test_email_goes_to_the_signed_in_administrator_only(mail, monkeypatch):
    client, state, sent, email_service = mail
    monkeypatch.setattr(email_service, "_smtp_configured", lambda: True)
    body = client.post("/api/v1/admin/system/test-email").json()["data"]
    assert body["sent"] is True and body["configured"] is True and state["user"].email in body["message"]
    assert sent == [(state["user"].email, "DDVS test email")]


def test_when_email_is_not_set_up_it_says_so_instead_of_pretending(mail, monkeypatch):
    client, _, sent, email_service = mail
    monkeypatch.setattr(email_service, "_smtp_configured", lambda: False)
    body = client.post("/api/v1/admin/system/test-email").json()["data"]
    assert body["sent"] is False and body["configured"] is False and "not set up" in body["message"]
    assert sent == []


@pytest.mark.parametrize("failure,expected", [
    ("smtplib.SMTPAuthenticationError(535, b'bad creds super-secret-password')", "username or password"),
    ("ConnectionRefusedError('no route')", "Could not reach the mail server"),
    ("TimeoutError()", "did not answer in time"),
    ("RuntimeError('Traceback internal detail')", "did not accept the message"),
])
def test_each_mail_failure_becomes_a_plain_sentence_with_no_secrets(mail, monkeypatch, failure, expected):
    client, _, _, email_service = mail
    monkeypatch.setattr(email_service, "_smtp_configured", lambda: True)
    monkeypatch.setattr(settings, "SMTP_PASSWORD", "super-secret-password")

    def broken(*_args):
        raise eval(failure)  # noqa: S307 - fixed strings from this test

    monkeypatch.setattr(email_service, "_send_email", broken)
    response = client.post("/api/v1/admin/system/test-email")
    body = response.json()["data"]
    assert body["sent"] is False and expected in body["message"]
    assert "super-secret-password" not in response.text and "Traceback" not in response.text


def test_the_test_email_cannot_be_used_to_flood_an_inbox(mail, monkeypatch):
    client, _, sent, email_service = mail
    monkeypatch.setattr(email_service, "_smtp_configured", lambda: True)
    assert client.post("/api/v1/admin/system/test-email").status_code == 200
    assert client.post("/api/v1/admin/system/test-email").status_code == 429
    assert len(sent) == 1


def test_only_the_platform_administrator_can_send_a_test_email(mail, db):
    client, state, sent, _ = mail
    state["user"] = _user(db, UserRole.institution_admin)
    assert client.post("/api/v1/admin/system/test-email").status_code == 403
    assert sent == []
