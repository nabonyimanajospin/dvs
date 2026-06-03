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


def override_get_db_with(user):
    def _override():
        yield SimpleNamespace(query=lambda *a, **k: SimpleNamespace(filter=lambda *a, **k: SimpleNamespace(first=lambda: user)))
    return _override


def test_login_sets_cookies_and_csrf(monkeypatch):
    user = SimpleNamespace(id=uuid4(), email="admin@dvs.rw", password_hash="hashed", is_active=True)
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


def _make_request(method: str, cookies: dict, headers: dict):
    req = MagicMock()
    req.method = method
    req.cookies = cookies
    req.headers = MagicMock()
    req.headers.get = lambda key, default=None: headers.get(key.lower(), default)
    return req


def test_csrf_required_for_cookie_session():
    csrf_value = "test-csrf-token-abc123"
    call_next = AsyncMock(return_value=MagicMock(status_code=200))

    # GET — should always pass regardless of tokens
    req = _make_request("GET", {}, {})
    result = asyncio.get_event_loop().run_until_complete(validate_csrf(req, call_next))
    assert result.status_code == 200

    # POST with no csrf_token cookie — API client, should pass
    req = _make_request("POST", {}, {})
    result = asyncio.get_event_loop().run_until_complete(validate_csrf(req, call_next))
    assert result.status_code == 200

    # POST with csrf_token cookie but no X-CSRF-Token header — must be rejected
    req = _make_request("POST", {"csrf_token": csrf_value}, {})
    result = asyncio.get_event_loop().run_until_complete(validate_csrf(req, call_next))
    assert result.status_code == 403

    # POST with csrf_token cookie and matching X-CSRF-Token header — must pass
    req = _make_request("POST", {"csrf_token": csrf_value}, {"x-csrf-token": csrf_value})
    result = asyncio.get_event_loop().run_until_complete(validate_csrf(req, call_next))
    assert result.status_code == 200

    # POST with Authorization header — API client, skip CSRF
    req = _make_request("POST", {"csrf_token": csrf_value}, {"authorization": "Bearer token123"})
    result = asyncio.get_event_loop().run_until_complete(validate_csrf(req, call_next))
    assert result.status_code == 200
