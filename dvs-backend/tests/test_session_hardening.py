import math
from datetime import datetime, timedelta, timezone
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from jose import jwt

from app.main import app
from app.core.config import settings
from app.core.database import get_db
from app.core.security import ALGORITHM, create_access_token, hash_password
from app.models.enums import UserRole
from app.models.outbox import EmailOutbox
from app.models.support import PasswordResetToken
from app.models.user import User
from app.models.refresh_session import RevokedToken


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _create_user(db, email="staff@test.ac.rw", password="Password123!"):
    user = User(
        email=email,
        password_hash=hash_password(password),
        role=UserRole.registrar,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def test_r06_staff_logout_access_token_revocation(client: TestClient, db):
    user = _create_user(db, "staff_logout@test.ac.rw", "Password123!")
    
    # 1. Login
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "staff_logout@test.ac.rw", "password": "Password123!"},
    )
    assert login_resp.status_code == 200
    access_token = login_resp.cookies.get("access_token")
    assert access_token is not None

    # 2. Access /auth/me with access token works
    me_resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access_token}"})
    assert me_resp.status_code == 200

    # 3. Logout (with CSRF header since session cookie is present)
    csrf_token = login_resp.cookies.get("csrf_token") or ""
    headers = {"Authorization": f"Bearer {access_token}"}
    if csrf_token:
        headers["X-CSRF-Token"] = csrf_token
    logout_resp = client.post("/api/v1/auth/logout", headers=headers)
    assert logout_resp.status_code == 200

    # 4. Replay access token must return 401
    replay_resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access_token}"})
    assert replay_resp.status_code == 401


def test_r07_staff_logout_preserves_holder_csrf():
    from fastapi import Response
    from app.core.cookies import set_student_session_cookies, clear_staff_session_cookies

    resp = Response()
    set_student_session_cookies(resp, "fake-student-token")
    # Response should have csrf_token_holder set
    cookie_headers = resp.headers.getlist("set-cookie") if hasattr(resp.headers, "getlist") else [resp.headers.get("set-cookie", "")]
    assert any("csrf_token_holder=" in h for h in cookie_headers)

    # Now clear staff session cookies on another response or the same response
    resp2 = Response()
    resp2.set_cookie("csrf_token_holder", "holder-secret")
    clear_staff_session_cookies(resp2)
    # csrf_token should be deleted (Max-Age=0), but csrf_token_holder should not be deleted
    cookies_cleared = [h for h in resp2.raw_headers if b"set-cookie" in h[0]]
    raw_text = b"".join(h[1] for h in cookies_cleared).decode()
    assert "csrf_token=;" in raw_text or "csrf_token=" in raw_text
    assert "csrf_token_holder=;" not in raw_text


def test_r02_jwt_claim_parse_errors_return_401(client: TestClient, db):
    user = _create_user(db, "jwt_claims@test.ac.rw")

    now = datetime.now(timezone.utc).timestamp()

    # 1. Null exp
    payload_null_exp = {
        "sub": str(user.id),
        "type": "access",
        "iat": now,
        "exp": None,
    }
    token_null_exp = jwt.encode(payload_null_exp, settings.SECRET_KEY, algorithm=ALGORITHM)
    r1 = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token_null_exp}"})
    assert r1.status_code == 401

    # 2. List exp
    payload_list_exp = {
        "sub": str(user.id),
        "type": "access",
        "iat": now,
        "exp": [1, 2, 3],
    }
    token_list_exp = jwt.encode(payload_list_exp, settings.SECRET_KEY, algorithm=ALGORITHM)
    r2 = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token_list_exp}"})
    assert r2.status_code == 401


def test_r03_reset_atomicity_and_outbox(client: TestClient, db, monkeypatch):
    user = _create_user(db, "reset_atomicity@test.ac.rw", "OldPassword123!")

    # Request password reset; the link goes straight to the mail sender, never into the outbox table
    from app.services import password_reset_service
    sent = []
    monkeypatch.setattr(password_reset_service, "dispatch_email_async", lambda _func, to, url: sent.append((to, url)))
    password_reset_service.request_password_reset(db, "reset_atomicity@test.ac.rw")

    assert db.query(EmailOutbox).filter(EmailOutbox.recipient == "reset_atomicity@test.ac.rw").first() is None
    (recipient, reset_url), = sent
    assert recipient == "reset_atomicity@test.ac.rw"
    raw_token = reset_url.split("/reset-password?token=")[1]

    # Perform password reset
    from app.services.password_reset_service import reset_password_with_token
    reset_password_with_token(db, raw_token, "NewStrongPassword456!")

    # Old password no longer works
    login_fail = client.post(
        "/api/v1/auth/login",
        json={"email": "reset_atomicity@test.ac.rw", "password": "OldPassword123!"},
    )
    assert login_fail.status_code == 401

    # New password works
    login_ok = client.post(
        "/api/v1/auth/login",
        json={"email": "reset_atomicity@test.ac.rw", "password": "NewStrongPassword456!"},
    )
    assert login_ok.status_code == 200
