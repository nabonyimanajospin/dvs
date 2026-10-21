"""Platform administrators must set up two-step sign-in (when REQUIRE_SUPER_ADMIN_MFA is on) - without being locked out."""
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import get_db
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.enums import UserRole
from app.models.user import User
from app.services.mfa_policy import MFA_REQUIRED_MESSAGE
from app.services.mfa_service import _decrypt_totp_secret, _totp

PASSWORD = "Password123!"


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _user(db, role, email):
    user = User(email=email, password_hash=hash_password(PASSWORD), role=role, is_active=True)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _headers(user):
    return {"Authorization": f"Bearer {create_access_token(str(user.id))}"}


def test_nothing_changes_while_the_requirement_is_off(client, db, monkeypatch):
    monkeypatch.setattr(settings, "REQUIRE_SUPER_ADMIN_MFA", False)
    admin = _user(db, UserRole.super_admin, "root-off@dvs.test")
    assert client.get("/api/v1/admin/stats", headers=_headers(admin)).status_code == 200
    assert client.get("/api/v1/auth/me", headers=_headers(admin)).json()["data"]["must_enroll_mfa"] is False


def test_without_mfa_every_admin_action_is_refused_but_the_way_in_stays_open(client, db, monkeypatch):
    monkeypatch.setattr(settings, "REQUIRE_SUPER_ADMIN_MFA", True)
    admin = _user(db, UserRole.super_admin, "root-on@dvs.test")
    headers = _headers(admin)

    refused = client.get("/api/v1/admin/stats", headers=headers)
    assert refused.status_code == 403
    assert refused.json()["error"]["message"] == MFA_REQUIRED_MESSAGE

    # The pages that set MFA up must keep working, or the administrator could never get out.
    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200 and me.json()["data"]["must_enroll_mfa"] is True
    assert client.get("/api/v1/auth/mfa/status", headers=headers).status_code == 200


def test_signing_in_still_works_and_says_mfa_setup_is_needed(client, db, monkeypatch):
    monkeypatch.setattr(settings, "REQUIRE_SUPER_ADMIN_MFA", True)
    _user(db, UserRole.super_admin, "root-login@example.org")
    response = client.post("/api/v1/auth/login", json={"email": "root-login@example.org", "password": PASSWORD})
    assert response.status_code == 200
    assert response.json()["data"]["user"]["must_enroll_mfa"] is True


def test_setting_up_mfa_lifts_the_requirement(client, db, monkeypatch):
    monkeypatch.setattr(settings, "REQUIRE_SUPER_ADMIN_MFA", True)
    admin = _user(db, UserRole.super_admin, "root-enrol@dvs.test")
    headers = _headers(admin)
    assert client.get("/api/v1/admin/stats", headers=headers).status_code == 403

    enrolled = client.post("/api/v1/auth/mfa/enroll", json={"current_password": PASSWORD}, headers=headers)
    assert enrolled.status_code == 200
    db.refresh(admin)
    code = f"{_totp(_decrypt_totp_secret(admin.mfa_secret_encrypted, str(admin.id))):06d}"
    assert client.post("/api/v1/auth/mfa/confirm", json={"code": code}, headers=headers).status_code == 200

    assert client.get("/api/v1/admin/stats", headers=headers).status_code == 200
    assert client.get("/api/v1/auth/me", headers=headers).json()["data"]["must_enroll_mfa"] is False


def test_other_roles_are_not_affected(client, db, monkeypatch):
    monkeypatch.setattr(settings, "REQUIRE_SUPER_ADMIN_MFA", True)
    institution_admin = _user(db, UserRole.institution_admin, "inst-admin@dvs.test")
    assert client.get("/api/v1/auth/me", headers=_headers(institution_admin)).json()["data"]["must_enroll_mfa"] is False
