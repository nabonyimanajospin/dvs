import time
from unittest.mock import patch
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.database import get_db
from app.core.security import hash_password
from app.models.enums import UserRole
from app.models.user import User
from app.services.mfa_service import _totp, _decrypt_totp_secret, issue_mfa_challenge_token


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _create_user(db, email="mfa_user@test.ac.rw", password="Password123!"):
    user = User(
        email=email,
        password_hash=hash_password(password),
        role=UserRole.institution_admin,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def test_mfa_enrollment_and_confirm(client: TestClient, db):
    user = _create_user(db, "mfa_enroll@test.ac.rw")
    from app.core.security import create_access_token
    token = create_access_token(str(user.id))

    headers = {"Authorization": f"Bearer {token}"}

    # 1. Initial status
    status_resp = client.get("/api/v1/auth/mfa/status", headers=headers)
    assert status_resp.status_code == 200
    assert status_resp.json()["data"]["mfa_enabled"] is False

    # 2. Enroll
    enroll_resp = client.post("/api/v1/auth/mfa/enroll", json={"current_password": "Password123!"}, headers=headers)
    assert enroll_resp.status_code == 200
    enroll_data = enroll_resp.json()["data"]
    assert "provisioning_uri" in enroll_data
    assert "recovery_codes" in enroll_data
    assert len(enroll_data["recovery_codes"]) == 10

    # 3. Confirm with valid TOTP code
    db.refresh(user)
    raw_secret = _decrypt_totp_secret(user.mfa_secret_encrypted, str(user.id))
    valid_code = f"{_totp(raw_secret):06d}"

    confirm_resp = client.post(
        "/api/v1/auth/mfa/confirm",
        json={"code": valid_code},
        headers=headers,
    )
    assert confirm_resp.status_code == 200
    assert confirm_resp.json()["data"]["status"] == "mfa_enabled"

    # 4. Status should now be enabled
    status_resp2 = client.get("/api/v1/auth/mfa/status", headers=headers)
    assert status_resp2.status_code == 200
    assert status_resp2.json()["data"]["mfa_enabled"] is True
    assert status_resp2.json()["data"]["recovery_codes_remaining"] == 10


def test_mfa_login_gate_and_verify(client: TestClient, db):
    user = _create_user(db, "mfa_login@test.ac.rw", "SecretPass123!")
    from app.core.security import create_access_token
    token = create_access_token(str(user.id))
    headers = {"Authorization": f"Bearer {token}"}

    # Enroll and confirm
    enroll_resp = client.post("/api/v1/auth/mfa/enroll", json={"current_password": "SecretPass123!"}, headers=headers)
    recovery_codes = enroll_resp.json()["data"]["recovery_codes"]
    db.refresh(user)
    raw_secret = _decrypt_totp_secret(user.mfa_secret_encrypted, str(user.id))
    valid_code = f"{_totp(raw_secret):06d}"
    client.post("/api/v1/auth/mfa/confirm", json={"code": valid_code}, headers=headers)

    # Now perform login: should return 202 Accepted + mfa_challenge_token
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "mfa_login@test.ac.rw", "password": "SecretPass123!"},
    )
    assert login_resp.status_code == 202
    login_data = login_resp.json()["data"]
    assert login_data["mfa_required"] is True
    challenge_token = login_data["mfa_challenge_token"]

    # Wrong code should fail with 401
    bad_verify = client.post(
        "/api/v1/auth/mfa/verify",
        json={"mfa_challenge_token": challenge_token, "code": "000000"},
    )
    assert bad_verify.status_code == 401

    # Correct TOTP code should succeed and return session
    fresh_code = f"{_totp(raw_secret):06d}"
    good_verify = client.post(
        "/api/v1/auth/mfa/verify",
        json={"mfa_challenge_token": challenge_token, "code": fresh_code},
    )
    assert good_verify.status_code == 200
    assert good_verify.json()["data"]["user"]["email"] == "mfa_login@test.ac.rw"
    assert "access_token" in good_verify.cookies or "access_token" in good_verify.headers.get("set-cookie", "")


def test_mfa_recovery_code_single_use(client: TestClient, db):
    user = _create_user(db, "mfa_recovery@test.ac.rw", "SecretPass123!")
    from app.core.security import create_access_token
    token = create_access_token(str(user.id))
    headers = {"Authorization": f"Bearer {token}"}

    # Enroll and confirm
    enroll_resp = client.post("/api/v1/auth/mfa/enroll", json={"current_password": "SecretPass123!"}, headers=headers)
    recovery_codes = enroll_resp.json()["data"]["recovery_codes"]
    db.refresh(user)
    raw_secret = _decrypt_totp_secret(user.mfa_secret_encrypted, str(user.id))
    valid_code = f"{_totp(raw_secret):06d}"
    client.post("/api/v1/auth/mfa/confirm", json={"code": valid_code}, headers=headers)

    # Login to get challenge token
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "mfa_recovery@test.ac.rw", "password": "SecretPass123!"},
    )
    challenge_token = login_resp.json()["data"]["mfa_challenge_token"]

    # Use first recovery code
    used_code = recovery_codes[0]
    verify_resp = client.post(
        "/api/v1/auth/mfa/verify",
        json={"mfa_challenge_token": challenge_token, "code": used_code},
    )
    assert verify_resp.status_code == 200

    # Get new challenge token
    login_resp2 = client.post(
        "/api/v1/auth/login",
        json={"email": "mfa_recovery@test.ac.rw", "password": "SecretPass123!"},
    )
    challenge_token2 = login_resp2.json()["data"]["mfa_challenge_token"]

    # Reusing the SAME recovery code must be rejected
    reuse_resp = client.post(
        "/api/v1/auth/mfa/verify",
        json={"mfa_challenge_token": challenge_token2, "code": used_code},
    )
    assert reuse_resp.status_code == 401

    # But another unused recovery code succeeds
    verify_resp2 = client.post(
        "/api/v1/auth/mfa/verify",
        json={"mfa_challenge_token": challenge_token2, "code": recovery_codes[1]},
    )
    assert verify_resp2.status_code == 200


def test_mfa_disable_with_password(client: TestClient, db):
    user = _create_user(db, "mfa_disable@test.ac.rw", "SecretPass123!")
    from app.core.security import create_access_token
    token = create_access_token(str(user.id))
    headers = {"Authorization": f"Bearer {token}"}

    # Enroll and confirm
    enroll_resp = client.post("/api/v1/auth/mfa/enroll", json={"current_password": "SecretPass123!"}, headers=headers)
    db.refresh(user)
    raw_secret = _decrypt_totp_secret(user.mfa_secret_encrypted, str(user.id))
    valid_code = f"{_totp(raw_secret):06d}"
    client.post("/api/v1/auth/mfa/confirm", json={"code": valid_code}, headers=headers)

    # Disable with wrong password fails
    bad_disable = client.request(
        "DELETE",
        "/api/v1/auth/mfa/enroll",
        json={"current_password": "WrongPassword!"},
        headers=headers,
    )
    assert bad_disable.status_code == 400

    # Disable with correct password succeeds
    good_disable = client.request(
        "DELETE",
        "/api/v1/auth/mfa/enroll",
        json={"current_password": "SecretPass123!"},
        headers=headers,
    )
    assert good_disable.status_code == 200
    assert good_disable.json()["data"]["status"] == "mfa_disabled"

    # Status shows disabled
    status_resp = client.get("/api/v1/auth/mfa/status", headers=headers)
    assert status_resp.json()["data"]["mfa_enabled"] is False


def test_mfa_expired_challenge(client: TestClient, db):
    user = _create_user(db, "mfa_expired@test.ac.rw", "SecretPass123!")
    from app.core.security import create_access_token
    token = create_access_token(str(user.id))
    headers = {"Authorization": f"Bearer {token}"}

    # Enroll and confirm
    client.post("/api/v1/auth/mfa/enroll", json={"current_password": "SecretPass123!"}, headers=headers)
    db.refresh(user)
    raw_secret = _decrypt_totp_secret(user.mfa_secret_encrypted, str(user.id))
    valid_code = f"{_totp(raw_secret):06d}"
    client.post("/api/v1/auth/mfa/confirm", json={"code": valid_code}, headers=headers)

    # Issue an expired challenge token
    from datetime import datetime, timedelta, timezone
    from jose import jwt as _jwt
    from app.core.config import settings
    from app.services.mfa_service import MFA_CHALLENGE_TOKEN_TYPE
    from uuid import uuid4

    expired_time = datetime.now(timezone.utc) - timedelta(minutes=10)
    payload = {
        "sub": str(user.id),
        "type": MFA_CHALLENGE_TOKEN_TYPE,
        "iat": expired_time.timestamp() - 60,
        "exp": expired_time,
        "jti": str(uuid4()),
    }
    expired_token = _jwt.encode(payload, settings.SECRET_KEY, algorithm="HS256")

    verify_resp = client.post(
        "/api/v1/auth/mfa/verify",
        json={"mfa_challenge_token": expired_token, "code": valid_code},
    )
    assert verify_resp.status_code == 401


# -- Enrolling must not be a way round the password or switch MFA off -----------------------------------------

def _headers_for(user):
    from app.core.security import create_access_token

    return {"Authorization": f"Bearer {create_access_token(str(user.id))}"}


def _turn_on_mfa(client, db, user, password):
    headers = _headers_for(user)
    client.post("/api/v1/auth/mfa/enroll", json={"current_password": password}, headers=headers)
    db.refresh(user)
    raw_secret = _decrypt_totp_secret(user.mfa_secret_encrypted, str(user.id))
    client.post("/api/v1/auth/mfa/confirm", json={"code": f"{_totp(raw_secret):06d}"}, headers=headers)
    db.refresh(user)
    return headers, raw_secret


def test_enrolling_needs_the_account_password(client: TestClient, db):
    user = _create_user(db, "mfa_needs_pw@test.ac.rw", "SecretPass123!")
    headers = _headers_for(user)

    assert client.post("/api/v1/auth/mfa/enroll", headers=headers).status_code == 422
    wrong = client.post("/api/v1/auth/mfa/enroll", json={"current_password": "not-it"}, headers=headers)
    assert wrong.status_code == 400
    db.refresh(user)
    assert user.mfa_secret_encrypted is None  # nothing was started


def test_a_hijacked_session_cannot_switch_mfa_off_by_enrolling_again(client: TestClient, db):
    user = _create_user(db, "mfa_hijack@test.ac.rw", "SecretPass123!")
    headers, raw_secret = _turn_on_mfa(client, db, user, "SecretPass123!")
    assert user.mfa_enabled is True
    original_secret = user.mfa_secret_encrypted

    # Even with the right password, enrolling over an active setup is refused: turn it off first.
    again = client.post("/api/v1/auth/mfa/enroll", json={"current_password": "SecretPass123!"}, headers=headers)
    assert again.status_code == 409
    db.refresh(user)
    assert user.mfa_enabled is True and user.mfa_secret_encrypted == original_secret

    # Login still asks for the second factor.
    login = client.post("/api/v1/auth/login", json={"email": "mfa_hijack@test.ac.rw", "password": "SecretPass123!"})
    assert login.status_code == 202 and login.json()["data"]["mfa_required"] is True


# -- The second step cannot be guessed at ---------------------------------------------------------------------

def test_second_step_locks_after_repeated_wrong_codes(client: TestClient, db):
    from app.api.v1.endpoints import auth as auth_endpoints

    user = _create_user(db, "mfa_lockout@test.ac.rw", "SecretPass123!")
    _headers, raw_secret = _turn_on_mfa(client, db, user, "SecretPass123!")
    auth_endpoints._login_limiter.record_success(f"mfa:{user.id}")
    challenge = client.post(
        "/api/v1/auth/login", json={"email": "mfa_lockout@test.ac.rw", "password": "SecretPass123!"}
    ).json()["data"]["mfa_challenge_token"]

    statuses = [
        client.post("/api/v1/auth/mfa/verify", json={"mfa_challenge_token": challenge, "code": "000000"}).status_code
        for _ in range(6)
    ]
    assert statuses[:5] == [401] * 5
    assert statuses[5] == 429

    # Even the right code is refused while locked.
    right = client.post(
        "/api/v1/auth/mfa/verify", json={"mfa_challenge_token": challenge, "code": f"{_totp(raw_secret):06d}"}
    )
    assert right.status_code == 429
    auth_endpoints._login_limiter.record_success(f"mfa:{user.id}")


def test_a_challenge_can_only_be_used_once(client: TestClient, db):
    user = _create_user(db, "mfa_once@test.ac.rw", "SecretPass123!")
    _headers, raw_secret = _turn_on_mfa(client, db, user, "SecretPass123!")
    challenge = client.post(
        "/api/v1/auth/login", json={"email": "mfa_once@test.ac.rw", "password": "SecretPass123!"}
    ).json()["data"]["mfa_challenge_token"]

    code = f"{_totp(raw_secret):06d}"
    first = client.post("/api/v1/auth/mfa/verify", json={"mfa_challenge_token": challenge, "code": code})
    assert first.status_code == 200
    replay = client.post("/api/v1/auth/mfa/verify", json={"mfa_challenge_token": challenge, "code": code})
    assert replay.status_code == 401
