"""Module 5: institution ↔ super-admin support messaging (authz, role tag, email escape, rate limit)."""
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.core.database import get_db
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services import email_service
from app.services.support_service import SUPPORT_MESSAGES_PER_HOUR, _enforce_send_rate_limit


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _staff(role: UserRole, inst_id=None):
    inst_id = inst_id or uuid4()
    user = User(
        id=uuid4(),
        email=f"{role.value}_{uuid4().hex[:6]}@dvs.rw",
        role=role,
        institution_id=inst_id,
        is_active=True,
        password_changed_at=datetime.now(timezone.utc),
    )
    user.institution = Institution(
        id=inst_id,
        name="Support Inst",
        code="SUP1",
        official_email="inst@dvs.rw",
        status=InstitutionStatus.approved,
        terms_agreed_at=datetime.now(timezone.utc),
    )
    return user


def _override(user):
    app.dependency_overrides[deps_module.get_current_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: MagicMock()


def test_unauthenticated_support_routes_are_401(client):
    assert client.get("/api/v1/institutions/support/messages").status_code == 401
    assert client.post(
        "/api/v1/institutions/support/messages",
        json={"subject": "Need help please", "body": "We need more billing detail."},
    ).status_code == 401
    assert client.post(
        f"/api/v1/admin/support/messages/{uuid4()}/reply",
        json={"body": "Here is a detailed admin reply."},
    ).status_code == 401


@pytest.mark.parametrize("role", [UserRole.registrar, UserRole.auditor, UserRole.institution_admin])
def test_institution_staff_can_post_support_message(client, monkeypatch, role):
    user = _staff(role)
    _override(user)
    captured = {}

    def fake_create(db, *, institution_id, sender, subject, body):
        captured["sender_role"] = sender.role.value
        captured["subject"] = subject
        return {
            "id": str(uuid4()),
            "sender_role": sender.role.value,
            "subject": subject,
            "body": body,
            "replies": [],
        }

    monkeypatch.setattr("app.api.v1.endpoints.institutions.create_support_message", fake_create)
    response = client.post(
        "/api/v1/institutions/support/messages",
        json={
            "subject": "Need help please",
            "body": "We need more billing detail.",
            "sender_role": "super_admin",
        },
    )
    assert response.status_code == 200, response.text
    assert captured["sender_role"] == role.value
    assert captured["sender_role"] != "super_admin"


def test_super_admin_cannot_post_institution_support(client, monkeypatch):
    user = User(
        id=uuid4(),
        email="sa@dvs.rw",
        role=UserRole.super_admin,
        is_active=True,
        password_changed_at=datetime.now(timezone.utc),
    )
    _override(user)
    monkeypatch.setattr(
        "app.api.v1.endpoints.institutions.create_support_message",
        lambda *a, **k: (_ for _ in ()).throw(AssertionError("must not create")),
    )
    response = client.post(
        "/api/v1/institutions/support/messages",
        json={"subject": "Need help please", "body": "We need more billing detail."},
    )
    assert response.status_code == 403


def test_institution_staff_cannot_reply_as_super_admin(client):
    _override(_staff(UserRole.institution_admin))
    response = client.post(
        f"/api/v1/admin/support/messages/{uuid4()}/reply",
        json={"body": "Here is a detailed admin reply."},
    )
    assert response.status_code == 403


def test_super_admin_reply_endpoint_is_wired(client, monkeypatch):
    admin = User(
        id=uuid4(),
        email="sa@dvs.rw",
        role=UserRole.super_admin,
        is_active=True,
        password_changed_at=datetime.now(timezone.utc),
    )
    _override(admin)
    message_id = uuid4()
    monkeypatch.setattr(
        "app.api.v1.endpoints.admin.reply_to_support_message",
        lambda db, mid, *, actor, body: {
            "id": str(mid),
            "status": "answered",
            "body": body,
            "replies": [{"body": body, "author_role": "super_admin"}],
        },
    )
    response = client.post(
        f"/api/v1/admin/support/messages/{message_id}/reply",
        json={"body": "Here is a detailed admin reply."},
    )
    assert response.status_code == 200, response.text
    assert response.json()["data"]["status"] == "answered"


def test_reply_email_escapes_html(monkeypatch):
    sent = {}

    def fake_send(to, subject, body):
        sent["body"] = body
        sent["to"] = to

    monkeypatch.setattr(email_service, "_send_email", fake_send)
    email_service.send_support_reply_notification(
        to_email="reg@example.com",
        institution_name="Acme <org>",
        subject="Help <please>",
        reply_body="<script>alert(1)</script>",
    )
    assert "<script>" not in sent["body"]
    assert "&lt;script&gt;" in sent["body"]
    assert "Acme &lt;org&gt;" in sent["body"]


def test_send_rate_limit_rejects_after_hourly_cap():
    db = SimpleNamespace()

    class _Q:
        def filter(self, *a, **k):
            return self

        def count(self):
            return SUPPORT_MESSAGES_PER_HOUR

    db.query = lambda *_a, **_k: _Q()
    sender = SimpleNamespace(id=uuid4())
    with pytest.raises(HTTPException) as exc:
        _enforce_send_rate_limit(db, sender)
    assert exc.value.status_code == 429
