"""Two-step sign-in is open to institution staff, and the setup answer is something a person can actually use (real PostgreSQL)."""
import base64
import uuid
from datetime import datetime, timezone
from urllib.parse import parse_qs, unquote, urlparse

import pytest
from fastapi.testclient import TestClient

from app.core.database import get_db
from app.core.security import hash_password
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.billing_service import seed_subscription_plans
from app.services.mfa_service import _decrypt_totp_secret, _totp

NOW = datetime.now(timezone.utc).replace(tzinfo=None)
PASSWORD = "Password123!"
PNG = b"\x89PNG\r\n\x1a\n"


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _staff(db, role=UserRole.registrar):
    seed_subscription_plans(db)  # an institution account needs the default plan to sign in
    tag = uuid.uuid4().hex[:6]
    inst = Institution(name=f"Staff College {tag}", code=f"SF{tag[:4].upper()}", official_email=f"sf-{tag}@test.example", status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    user = User(email=f"{role.value}-{tag}@test.example", password_hash=hash_password(PASSWORD), role=role, institution_id=inst.id, is_active=True, password_changed_at=NOW)
    db.add(user)
    db.commit()
    return user


def _sign_in(client, email):
    response = client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return {"X-CSRF-Token": client.cookies.get("csrf_token") or ""}


@pytest.mark.parametrize("role", [UserRole.registrar, UserRole.institution_admin, UserRole.auditor])
def test_institution_staff_can_turn_on_two_step_sign_in_and_must_then_use_it(client, db, role):
    user = _staff(db, role)
    csrf = _sign_in(client, user.email)

    enrolled = client.post("/api/v1/auth/mfa/enroll", json={"current_password": PASSWORD}, headers=csrf)
    assert enrolled.status_code == 200, enrolled.text
    db.refresh(user)
    code = f"{_totp(_decrypt_totp_secret(user.mfa_secret_encrypted, str(user.id))):06d}"
    assert client.post("/api/v1/auth/mfa/confirm", json={"code": code}, headers=csrf).status_code == 200

    # A fresh browser now gets a code challenge, not a session.
    fresh = TestClient(app)
    challenge = fresh.post("/api/v1/auth/login", json={"email": user.email, "password": PASSWORD})
    assert challenge.status_code == 202 and challenge.json()["data"]["mfa_required"] is True
    assert not fresh.cookies.get("access_token")


def test_the_setup_answer_has_a_scannable_picture_and_a_key_that_can_be_typed(client, db):
    user = _staff(db)
    csrf = _sign_in(client, user.email)
    data = client.post("/api/v1/auth/mfa/enroll", json={"current_password": PASSWORD}, headers=csrf).json()["data"]

    assert base64.b64decode(data["qr_png_base64"]).startswith(PNG)
    secret = parse_qs(urlparse(data["provisioning_uri"]).query)["secret"][0]
    assert data["manual_key"].replace(" ", "") == secret
    assert all(len(group) <= 4 for group in data["manual_key"].split(" "))  # groups of four, easy to type


def test_the_authenticator_app_shows_the_email_not_a_long_id(client, db):
    user = _staff(db)
    csrf = _sign_in(client, user.email)
    uri = client.post("/api/v1/auth/mfa/enroll", json={"current_password": PASSWORD}, headers=csrf).json()["data"]["provisioning_uri"]
    label = unquote(urlparse(uri).path)
    assert user.email in label and str(user.id) not in uri
    assert "issuer=DDVS" in uri


def test_setting_it_up_needs_the_password_so_a_stolen_session_cannot_change_it(client, db):
    user = _staff(db)
    csrf = _sign_in(client, user.email)
    assert client.post("/api/v1/auth/mfa/enroll", json={"current_password": "not-the-password"}, headers=csrf).status_code == 400


def test_a_code_copied_with_its_space_is_accepted():
    """Authenticator apps show codes as '123 456'. Pasting that must work, not fail on the space."""
    import os

    from app.services.mfa_service import _verify_totp

    key = os.urandom(20)
    code = f"{_totp(key):06d}"
    assert _verify_totp(key, code)
    assert _verify_totp(key, f"{code[:3]} {code[3:]}")
    assert _verify_totp(key, f" {code[:3]}\u00a0{code[3:]} ")
    assert not _verify_totp(key, "12345a")
    assert not _verify_totp(key, "")
