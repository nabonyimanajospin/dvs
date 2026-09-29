import pytest
pytest.importorskip("fastapi")

import asyncio
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import AsyncMock, MagicMock

from fastapi.testclient import TestClient

from app.api.v1.endpoints import auth as auth_endpoints
from app.main import app
from app.middleware.csrf import validate_csrf
from tests.conftest import make_login_db


def override_get_db_with(user):
    def _override():
        yield make_login_db(user)
    return _override


def test_login_sets_cookies_and_csrf(monkeypatch):
    from app.models.enums import UserRole
    user = SimpleNamespace(id=uuid4(), email="admin@dvs.rw", password_hash="hashed", is_active=True, role=UserRole.institution_admin, password_changed_at=None, institution_id=None)
    app.dependency_overrides[auth_endpoints.get_db] = override_get_db_with(user)
    monkeypatch.setattr(auth_endpoints, "verify_password", lambda plain, hashed: plain == "secret")
    monkeypatch.setattr(auth_endpoints, "create_access_token", lambda subject: f"token-for-{subject}")

    with TestClient(app) as client:
        resp = client.post("/api/v1/auth/login", json={"email": "admin@dvs.rw", "password": "secret"})
        assert resp.status_code == 200
        assert "access_token" in resp.cookies
        assert "refresh_token" in resp.cookies
        assert "csrf_token" in resp.cookies

    app.dependency_overrides.clear()


def _make_request(method: str, cookies: dict, headers: dict, path: str = "/api/v1/documents"):
    req = MagicMock()
    req.method = method
    req.url.path = path
    req.cookies = cookies
    req.headers = MagicMock()
    req.headers.get = lambda key, default=None: headers.get(key.lower(), default)
    return req


def test_csrf_required_for_cookie_session():
    csrf_value = "test-csrf-token-abc123"
    call_next = AsyncMock(return_value=MagicMock(status_code=200))

    # GET — should always pass regardless of tokens
    req = _make_request("GET", {}, {})
    result = asyncio.run(validate_csrf(req, call_next))
    assert result.status_code == 200

    # POST with no csrf_token cookie — API client, should pass
    req = _make_request("POST", {}, {})
    result = asyncio.run(validate_csrf(req, call_next))
    assert result.status_code == 200

    # POST with csrf_token cookie but no X-CSRF-Token header — must be rejected
    req = _make_request("POST", {"csrf_token": csrf_value}, {})
    result = asyncio.run(validate_csrf(req, call_next))
    assert result.status_code == 403

    # POST with csrf_token cookie and matching X-CSRF-Token header — must pass
    req = _make_request("POST", {"csrf_token": csrf_value}, {"x-csrf-token": csrf_value})
    result = asyncio.run(validate_csrf(req, call_next))
    assert result.status_code == 200

    # POST with Authorization header — API client, skip CSRF
    req = _make_request("POST", {"csrf_token": csrf_value}, {"authorization": "Bearer token123"})
    result = asyncio.run(validate_csrf(req, call_next))
    assert result.status_code == 200


@pytest.mark.parametrize("path,header_token,expected", [
    ("/api/v1/documents", "staff-csrf", 200),
    ("/api/v1/documents", "holder-csrf", 403),
    ("/api/v1/student-portal/logout", "holder-csrf", 200),
    ("/api/v1/student-portal/logout", "staff-csrf", 403),
])
def test_coexisting_portals_use_the_csrf_token_for_the_api_route(path, header_token, expected):
    cookies = {
        "access_token": "staff-session",
        "student_access_token": "holder-session",
        "csrf_token": "staff-csrf",
        "csrf_token_holder": "holder-csrf",
    }
    call_next = AsyncMock(return_value=SimpleNamespace(status_code=200))
    result = asyncio.run(validate_csrf(
        _make_request("POST", cookies, {"x-csrf-token": header_token}, path), call_next,
    ))
    assert result.status_code == expected
    assert call_next.await_count == (1 if expected == 200 else 0)


def test_logout_clears_cookies_with_correct_flags():
    with TestClient(app) as client:
        resp = client.post("/api/v1/auth/logout")
        assert resp.status_code == 200
        # When deleting a cookie, Starlette sets Max-Age=0 (or path="/")
        # Check the response headers for Set-Cookie with max-age=0
        set_cookie_headers = resp.headers.get_list("set-cookie")
        assert len(set_cookie_headers) >= 3

        # Make sure that flags match their set counterparts (e.g. httponly for access/refresh tokens)
        access_cookie = [h for h in set_cookie_headers if "access_token" in h][0]
        refresh_cookie = [h for h in set_cookie_headers if "refresh_token" in h][0]
        csrf_cookie = [h for h in set_cookie_headers if "csrf_token" in h][0]

        assert "Max-Age=0" in access_cookie or "expires=" in access_cookie.lower()
        assert "HttpOnly" in access_cookie
        assert "SameSite=lax" in access_cookie

        assert "Max-Age=0" in refresh_cookie or "expires=" in refresh_cookie.lower()
        assert "HttpOnly" in refresh_cookie
        assert "SameSite=lax" in refresh_cookie

        assert "Max-Age=0" in csrf_cookie or "expires=" in csrf_cookie.lower()
        assert "HttpOnly" not in csrf_cookie
        assert "SameSite=lax" in csrf_cookie

