import pytest

pytest.importorskip("fastapi")
pytest.importorskip("pydantic")
pytest.importorskip("pydantic_settings")
pytest.importorskip("jose")
pytest.importorskip("passlib")
pytest.importorskip("email_validator")

from fastapi.testclient import TestClient

from app.main import app


def test_health_endpoint_includes_request_id_header():
    client = TestClient(app)

    response = client.get("/health", headers={"x-request-id": "test-request-id"})

    assert response.status_code == 200
    assert response.headers["x-request-id"] == "test-request-id"
    from app.core.config import settings

    assert response.json() == {"status": "ok", "app": settings.APP_NAME}


def test_auth_me_without_token_uses_standard_error_envelope():
    client = TestClient(app)

    response = client.get("/api/v1/auth/me", headers={"x-request-id": "auth-me-test"})

    body = response.json()
    assert response.status_code == 401
    assert response.headers["x-request-id"] == "auth-me-test"
    assert body["success"] is False
    assert body["data"] is None
    assert body["error"]["code"] == "HTTP_401"
    assert body["request_id"] == "auth-me-test"
