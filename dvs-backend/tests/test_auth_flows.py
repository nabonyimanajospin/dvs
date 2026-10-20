"""
Tests for auth endpoints:
  - POST /auth/refresh — valid token, invalid token, missing token
  - POST /auth/change-password — wrong current password, same password, success
  - Login suspended institution check — always fires regardless of JOIN result
"""
import pytest
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app
from app.api import deps as deps_module
from app.api.v1.endpoints import auth as auth_endpoints
from app.core.security import hash_password, create_refresh_token
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


# ── /auth/refresh ─────────────────────────────────────────────────────────────

def test_refresh_with_valid_token_returns_new_access_token(client):
    user_id = uuid4()
    session_id = uuid4()
    refresh_token = create_refresh_token(str(user_id), jti=str(session_id))

    user = SimpleNamespace(
        id=user_id,
        email="test@dvs.rw",
        is_active=True,
        role=UserRole.registrar,
        institution_id=None,
    )

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = user
    from datetime import datetime, timedelta, timezone
    q.with_for_update.return_value.first.return_value = SimpleNamespace(
        id=session_id, user_id=user_id, family_id=uuid4(), revoked_at=None,
        expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=1),
    )
    db = MagicMock()
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[auth_endpoints.get_db] = mock_db

    response = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_token},
    )
    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    # Tokens stay in httpOnly cookies — not in the JSON body.
    assert "access_token" not in body["data"]
    assert "access_token" in response.cookies
    assert body["data"].get("token_type") == "bearer"


def test_refresh_with_invalid_token_returns_401(client):
    db = MagicMock()
    app.dependency_overrides[auth_endpoints.get_db] = lambda: (yield db)

    response = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": "this.is.not.valid"},
    )
    assert response.status_code == 401
    assert response.json()["success"] is False


def test_refresh_with_empty_token_returns_401(client):
    db = MagicMock()
    app.dependency_overrides[auth_endpoints.get_db] = lambda: (yield db)

    response = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": ""},
    )
    assert response.status_code == 401


# ── /auth/change-password ─────────────────────────────────────────────────────

def _make_user(password: str, role=UserRole.registrar):
    return SimpleNamespace(
        id=uuid4(),
        email="user@dvs.rw",
        password_hash=hash_password(password),
        is_active=True,
        role=role,
        institution_id=None,
    )


def _db_gen(db=None):
    def _gen():
        yield db or MagicMock()
    return _gen


def test_change_password_wrong_current_returns_400(client):
    user = _make_user("CorrectPassword1!")
    app.dependency_overrides[deps_module.get_current_user] = lambda: user
    app.dependency_overrides[auth_endpoints.get_db] = _db_gen()

    response = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "WrongPassword1!", "new_password": "NewPassword1!"},
    )
    assert response.status_code == 400
    assert "incorrect" in response.json()["error"]["message"].lower()


def test_change_password_same_as_current_returns_400(client):
    user = _make_user("SamePassword1!")
    app.dependency_overrides[deps_module.get_current_user] = lambda: user
    app.dependency_overrides[auth_endpoints.get_db] = _db_gen()

    response = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "SamePassword1!", "new_password": "SamePassword1!"},
    )
    assert response.status_code == 400
    assert "different" in response.json()["error"]["message"].lower()


def test_change_password_success(client):
    user = _make_user("OldPassword1!")
    app.dependency_overrides[deps_module.get_current_user] = lambda: user

    db = MagicMock()
    app.dependency_overrides[auth_endpoints.get_db] = _db_gen(db)

    response = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "OldPassword1!", "new_password": "NewPassword1!"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["status"] == "password_changed"
    assert body["data"]["user"]["must_change_password"] is False


# ── Suspended institution always blocked on login ─────────────────────────────

def test_login_blocked_when_institution_suspended_via_join(client):
    """
    The fix: even when the DB JOIN returns inst correctly (inst is not None),
    a suspended institution must still block login.
    The old bug only checked `if institution_id and not inst` — if inst came
    from the JOIN it was never None, so the suspended check was silently skipped.
    """
    institution_id = uuid4()
    inst = SimpleNamespace(
        id=institution_id,
        status=InstitutionStatus.suspended,
        official_email="admin@suspended.ac.rw",
    )
    user = SimpleNamespace(
        id=uuid4(),
        email="admin@suspended.ac.rw",
        password_hash=hash_password("Password123!"),
        is_active=True,
        role=UserRole.institution_admin,
        institution_id=institution_id,
    )

    # JOIN returns (user, inst) — inst is NOT None, exposing the old bug
    class _FakeJoinQuery:
        def outerjoin(self, *a, **kw): return self
        def filter(self, *a, **kw): return self
        def first(self): return (user, inst)

    class _FakeDB:
        def query(self, *a, **kw): return _FakeJoinQuery()

    def _db_override():
        yield _FakeDB()

    app.dependency_overrides[auth_endpoints.get_db] = _db_override

    response = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@suspended.ac.rw", "password": "Password123!"},
    )
    assert response.status_code == 403
    assert "suspended" in response.json()["error"]["message"].lower()


def test_login_blocks_needs_info_institution_with_403(client):
    """
    Empirical Assertion: An institution in needs_info status attempting to log in
    MUST receive HTTP 403 Forbidden with a direct message explaining action required.
    """
    from app.core.security import hash_password

    inst = SimpleNamespace(
        id=uuid4(),
        status=InstitutionStatus.needs_info,
        official_email="applicant@unapproved.ac.rw",
        # The status is only shown to someone who knows the password chosen when applying.
        pending_password_hash=hash_password("AnyPassword123!"),
    )

    class _FakeNoUserQuery:
        def outerjoin(self, *a, **kw): return self
        def filter(self, *a, **kw): return self
        def first(self): return None  # No active User account exists prior to superadmin approval

    class _FakeInstQuery:
        def filter(self, *a, **kw): return self
        def first(self): return inst

    class _FakeDB:
        def query(self, model, *a, **kw):
            if model == Institution:
                return _FakeInstQuery()
            return _FakeNoUserQuery()

    def _db_override():
        yield _FakeDB()

    app.dependency_overrides[auth_endpoints.get_db] = _db_override

    response = client.post(
        "/api/v1/auth/login",
        json={"email": "applicant@unapproved.ac.rw", "password": "AnyPassword123!"},
    )
    assert response.status_code == 403
    assert response.json()["success"] is False
    assert "additional information" in response.json()["error"]["message"].lower()


# ── /auth/google ─────────────────────────────────────────────────────────────

def test_google_login_success(client, monkeypatch):
    user_id = uuid4()
    inst_id = uuid4()
    user = SimpleNamespace(
        id=user_id,
        email="staff@ur.ac.rw",
        is_active=True,
        role=UserRole.institution_admin,
        institution_id=inst_id,
        password_changed_at="2026-01-01",
        mfa_enabled=False,
        mfa_secret_encrypted=None,
    )
    inst = SimpleNamespace(
        id=inst_id,
        status=InstitutionStatus.approved,
        terms_agreed_at="2026-01-01",
        paid_status="unpaid",
        billing_status="trial",
    )

    async def _mock_verify(id_token: str):
        assert id_token == "valid-mock-token"
        return {"email": "staff@ur.ac.rw", "email_verified": "true"}

    monkeypatch.setattr(auth_endpoints, "_verify_google_token", _mock_verify)
    # This test covers login and session issue; the profile payload has its own tests.
    monkeypatch.setattr(
        auth_endpoints, "build_current_user_payload", lambda _db, u: {"email": u.email}
    )

    class _FakeJoinQuery:
        def outerjoin(self, *a, **kw): return self
        def options(self, *a, **kw): return self
        def filter(self, *a, **kw): return self
        def order_by(self, *a, **kw): return self
        def first(self): return (user, inst)

    class _FakeAuditQuery:
        def order_by(self, *a, **kw): return self
        def first(self): return None

    class _FakeInstitutionQuery(_FakeJoinQuery):
        def first(self): return inst

    class _FakeDB:
        def query(self, model, *a, **kw):
            from app.models.logs import AuditLog
            if model == AuditLog:
                return _FakeAuditQuery()
            # query(User, Institution) is a join; single-model queries return the institution.
            return _FakeJoinQuery() if a else _FakeInstitutionQuery()
        def add(self, *a, **kw): pass
        def flush(self): pass
        def commit(self): pass

    def _db_override():
        yield _FakeDB()

    app.dependency_overrides[auth_endpoints.get_db] = _db_override

    response = client.post(
        "/api/v1/auth/google",
        json={"id_token": "valid-mock-token"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["user"]["email"] == "staff@ur.ac.rw"
    assert "access_token" in response.cookies


def test_google_login_unregistered_email_returns_404(client, monkeypatch):
    async def _mock_verify(id_token: str):
        return {"email": "unknown@gmail.com", "email_verified": "true"}

    monkeypatch.setattr(auth_endpoints, "_verify_google_token", _mock_verify)

    class _FakeEmptyQuery:
        def outerjoin(self, *a, **kw): return self
        def filter(self, *a, **kw): return self
        def first(self): return None

    class _FakeDB:
        def query(self, *a, **kw): return _FakeEmptyQuery()

    def _db_override():
        yield _FakeDB()

    app.dependency_overrides[auth_endpoints.get_db] = _db_override

    response = client.post(
        "/api/v1/auth/google",
        json={"id_token": "mock-token-unregistered"},
    )
    assert response.status_code == 404
    body = response.json()
    assert body["success"] is False
    assert "No DDVS account is registered" in body["error"]["message"]


def test_google_login_suspended_institution_returns_403(client, monkeypatch):
    user_id = uuid4()
    inst_id = uuid4()
    user = SimpleNamespace(
        id=user_id,
        email="admin@suspended.rw",
        is_active=True,
        role=UserRole.institution_admin,
        institution_id=inst_id,
        mfa_enabled=False,
    )
    inst = SimpleNamespace(
        id=inst_id,
        status=InstitutionStatus.suspended,
    )

    async def _mock_verify(id_token: str):
        return {"email": "admin@suspended.rw", "email_verified": "true"}

    monkeypatch.setattr(auth_endpoints, "_verify_google_token", _mock_verify)

    class _FakeJoinQuery:
        def outerjoin(self, *a, **kw): return self
        def filter(self, *a, **kw): return self
        def first(self): return (user, inst)

    class _FakeDB:
        def query(self, *a, **kw): return _FakeJoinQuery()

    def _db_override():
        yield _FakeDB()

    app.dependency_overrides[auth_endpoints.get_db] = _db_override

    response = client.post(
        "/api/v1/auth/google",
        json={"id_token": "valid-token"},
    )
    assert response.status_code == 403
    assert "suspended" in response.json()["error"]["message"].lower()

