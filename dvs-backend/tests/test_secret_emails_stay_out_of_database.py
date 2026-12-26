"""One-time codes and reset links are sent directly, never stored; an email with no mail server is never "sent"."""
import re
import smtplib
import uuid

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.core.config import settings
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.outbox import EmailOutbox
from app.models.student import Student
from app.models.support import PasswordResetToken
from app.models.user import User
from app.services import email_service, outbox_service, password_reset_service


@pytest.fixture
def institution(db):
    row = Institution(
        name=f"Secrets {uuid.uuid4().hex[:6]}", code=uuid.uuid4().hex[:6].upper(),
        official_email=f"{uuid.uuid4().hex[:6]}@secrets.test", status=InstitutionStatus.approved,
    )
    db.add(row)
    db.flush()
    return row


@pytest.fixture
def client(db):
    app.dependency_overrides[deps.get_db] = lambda: db
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def delivered(monkeypatch):
    """Run background emails at once, and collect what would reach the mail server."""
    mail = []
    monkeypatch.setattr(email_service, "_send_email", lambda to, subject, body: mail.append((to, subject, body)) or True)
    now = lambda func, *args, **kwargs: func(*args, **kwargs)  # noqa: E731
    monkeypatch.setattr("app.api.v1.endpoints.student_portal.dispatch_email_async", now)
    monkeypatch.setattr(password_reset_service, "dispatch_email_async", now)
    return mail


def _outbox_text(db) -> str:
    return "\n".join(f"{r.subject} {r.body} {r.payload_metadata}" for r in db.query(EmailOutbox).all())


def test_student_code_is_sent_works_and_is_never_stored(db, client, institution, delivered):
    email = f"{uuid.uuid4().hex[:8]}@example.com"
    db.add(Student(institution_id=institution.id, student_number="S-1", full_name="Test Holder", email=email, created_by=_staff(db, institution).id))
    db.flush()
    before = db.query(EmailOutbox).count()

    known = client.post("/api/v1/student-portal/otp/request", json={"email": email})
    (to, _subject, body), = delivered
    code = re.search(r"\b(\d{6})\b", body).group(1)

    assert to == email
    assert db.query(EmailOutbox).count() == before and code not in _outbox_text(db)

    unknown = client.post("/api/v1/student-portal/otp/request", json={"email": "nobody@example.com"})
    assert (known.status_code, known.json()["data"]) == (unknown.status_code, unknown.json()["data"])
    assert len(delivered) == 1

    assert client.post("/api/v1/student-portal/otp/verify", json={"email": email, "code": code}).status_code == 200


def _staff(db, institution):
    user = User(
        email=f"{uuid.uuid4().hex[:8]}@example.com", password_hash="x", role=UserRole.registrar,
        institution_id=institution.id, is_active=True,
    )
    db.add(user)
    db.flush()
    return user


def test_reset_link_is_sent_works_and_is_never_stored(db, client, institution, delivered):
    user = _staff(db, institution)
    before = db.query(EmailOutbox).count()

    known = client.post("/api/v1/auth/forgot-password", json={"email": user.email})
    unknown = client.post("/api/v1/auth/forgot-password", json={"email": "nobody@example.com"})
    assert (known.status_code, known.json()["data"]) == (unknown.status_code, unknown.json()["data"])

    (to, _subject, body), = delivered
    token = re.search(r"token=([\w-]+)", body).group(1)
    assert to == user.email
    assert db.query(EmailOutbox).count() == before and token not in _outbox_text(db)

    password_reset_service.reset_password_with_token(db, token, "A-new-password-1")
    assert db.query(PasswordResetToken).filter_by(user_id=user.id).one().used_at is not None


def test_no_reset_link_goes_out_when_the_request_is_not_saved(db, institution, delivered, monkeypatch):
    user = _staff(db, institution)

    def broken_commit():
        raise RuntimeError("database went away")

    monkeypatch.setattr(db, "commit", broken_commit)
    with pytest.raises(RuntimeError):
        password_reset_service.request_password_reset(db, user.email)
    assert delivered == []


SECRET = "<p>Your code is <b>482913</b></p><p><a href='https://ddvs.test/reset-password?token=abc'>Reset</a></p>"


@pytest.mark.parametrize("env", ["production", "staging", "Production", "test"])
def test_without_a_mail_server_content_is_never_shown_outside_development(monkeypatch, capsys, caplog, env):
    monkeypatch.setattr(settings, "ENV", env)
    caplog.set_level("DEBUG")
    assert email_service._send_email("a@b.test", "Your code", SECRET) is False
    shown = "".join(capsys.readouterr()) + caplog.text
    assert "482913" not in shown and "token=abc" not in shown


def test_a_developer_can_still_read_codes_and_links_in_the_terminal(monkeypatch, capsys):
    monkeypatch.setattr(settings, "ENV", "development")
    assert email_service._send_email("a@b.test", "Your code", SECRET) is False
    shown = capsys.readouterr().out
    assert "482913" in shown and "https://ddvs.test/reset-password?token=abc" in shown


class _Server:
    refuse = False

    def __init__(self, *_, **__): pass
    def __enter__(self): return self
    def __exit__(self, *_): return False
    def starttls(self): pass
    def login(self, *_): pass

    def sendmail(self, *_):
        if self.refuse:
            raise smtplib.SMTPServerDisconnected("connection lost")


@pytest.mark.parametrize("server, expected, attempts_left", [
    ("missing", "not_sent", False), ("failing", "pending", True), ("working", "sent", False),
])
def test_the_outbox_records_what_really_happened(db, monkeypatch, server, expected, attempts_left):
    if server != "missing":
        for name in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"):
            monkeypatch.setattr(settings, name, "x")
        monkeypatch.setattr(smtplib, "SMTP", type("Server", (_Server,), {"refuse": server == "failing"}))
    db.query(EmailOutbox).delete()
    row = outbox_service.queue_transactional_email(db, "a@b.test", "News", "<p>News</p>")
    db.flush()

    sent = outbox_service.process_pending_outbox_emails(db)

    assert row.status == expected
    assert sent == (1 if expected == "sent" else 0)
    assert (row.sent_at is not None) == (expected == "sent")
    assert (row.next_retry_at is not None) == attempts_left
    assert bool(row.error_message) == (expected != "sent")


def test_an_admin_is_not_told_a_password_was_emailed_when_it_was_not():
    from app.services.institution_user_service import _deliver_temp_password

    assert _deliver_temp_password(to_email="a@b.test", institution_name="X", role="registrar", temp_password="secret") is False
