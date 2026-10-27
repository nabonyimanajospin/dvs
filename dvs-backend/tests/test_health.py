"""Unit tests for the detailed readiness endpoint without live services."""

import json
from types import SimpleNamespace

import pytest

pytest.importorskip("fastapi")

from sqlalchemy.exc import SQLAlchemyError

from app import main as main_module
from app.core import database
from app.services import readiness


class _Pool:
    def size(self):
        return 5

    def checkedin(self):
        return 5

    def checkedout(self):
        return 0

    def overflow(self):
        return 0


class _HealthySession:
    def execute(self, *_args, **_kwargs):
        return None

    def close(self):
        return None


class _UnavailableSession(_HealthySession):
    def execute(self, *_args, **_kwargs):
        raise SQLAlchemyError("database down")


def _configure_health_dependencies(monkeypatch, session, storage_path):
    monkeypatch.setattr(readiness, "SessionLocal", lambda: session)
    monkeypatch.setattr(database, "engine", SimpleNamespace(pool=_Pool()))
    monkeypatch.setattr(readiness.settings, "UPLOAD_DIR", str(storage_path))


def test_detailed_health_ok_when_database_and_storage_available(monkeypatch, tmp_path):
    _configure_health_dependencies(monkeypatch, _HealthySession(), tmp_path)

    response = main_module.detailed_health()

    assert response.status_code == 200
    body = json.loads(response.body)
    assert body["status"] == "ok"
    assert body["checks"]["app"] == "ok"
    assert body["checks"]["database"] == "ok"
    assert body["checks"]["storage"] == "ok"
    assert body["checks"]["redis"] in {"ok", "not_configured"}
    assert "db_pool" not in body  # pool numbers are not published on the public page


def test_detailed_health_returns_503_when_database_unavailable(monkeypatch, tmp_path):
    _configure_health_dependencies(monkeypatch, _UnavailableSession(), tmp_path)

    response = main_module.detailed_health()

    assert response.status_code == 503
    body = json.loads(response.body)
    assert body["status"] == "degraded"
    assert body["checks"]["database"] == "error"
