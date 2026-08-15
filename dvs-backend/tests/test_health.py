"""Health endpoint tests."""

import pytest

pytest.importorskip("fastapi")

from fastapi.testclient import TestClient

from app.main import app


def test_detailed_health_ok_when_database_and_storage_available():
    client = TestClient(app)

    response = client.get("/health/detailed")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["checks"]["app"] == "ok"
    assert body["checks"]["database"] == "ok"
    assert body["checks"]["storage"] == "ok"
    assert body["checks"]["redis"] in {"ok", "not_configured"}


def test_detailed_health_returns_503_when_database_unavailable(monkeypatch):
    from sqlalchemy.exc import SQLAlchemyError

    from app import main as main_module

    class BrokenSession:
        def execute(self, *_args, **_kwargs):
            raise SQLAlchemyError("database down")

        def close(self):
            return None

    monkeypatch.setattr(main_module, "SessionLocal", lambda: BrokenSession())

    client = TestClient(app)
    response = client.get("/health/detailed")

    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "degraded"
    assert body["checks"]["database"] == "error"
