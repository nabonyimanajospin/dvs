"""Verifier access keys: shown once, stored as a hash, a higher limit for the holder, refused when wrong (real PostgreSQL)."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.api.v1.endpoints import verification as verification_endpoints
from app.main import app
from app.models.api_key import ApiKey
from app.models.enums import UserRole
from app.models.logs import AuditLog, VerificationLog
from app.models.user import User
from app.services import api_keys
from app.services.rate_limit import InMemoryRateLimiter

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def api(db, monkeypatch):
    # Small limits so the difference between an anonymous visitor and a key holder shows in a handful of calls.
    monkeypatch.setattr(verification_endpoints, "_rate_limiter", InMemoryRateLimiter(max_requests=3, window_seconds=60))
    monkeypatch.setattr(verification_endpoints, "_api_key_limiter", InMemoryRateLimiter(max_requests=8, window_seconds=60))
    admin = User(email=f"root-{uuid.uuid4().hex[:6]}@test.example", password_hash="x", role=UserRole.super_admin, password_changed_at=NOW)
    registrar = User(email=f"reg-{uuid.uuid4().hex[:6]}@test.example", password_hash="x", role=UserRole.registrar, password_changed_at=NOW)
    db.add_all([admin, registrar])
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    state = {"user": admin}
    app.dependency_overrides[deps.get_current_user] = lambda: state["user"]
    try:
        yield TestClient(app, raise_server_exceptions=False), state, admin, registrar
    finally:
        app.dependency_overrides.clear()


def _make(client, name="Acme Recruitment"):
    response = client.post("/api/v1/admin/system/api-keys", json={"name": name})
    assert response.status_code == 200, response.text
    return response.json()["data"]


def _check(client, key=None, doc="NOPE-123"):
    return client.get(f"/api/v1/verification/{doc}", headers={"X-API-Key": key} if key else {})


def test_a_new_key_is_shown_once_and_only_its_hash_is_kept(api, db):
    client, *_ = api
    made = _make(client)
    assert made["key"].startswith("ddvs_") and len(made["key"]) > 40
    row = db.query(ApiKey).one()
    assert row.key_hash == api_keys.hash_key(made["key"]) and made["key"] not in (row.key_hash, row.prefix)
    listed = client.get("/api/v1/admin/system/api-keys")
    assert made["key"] not in listed.text and row.key_hash not in listed.text  # not in any later answer
    assert listed.json()["data"]["keys"][0]["prefix"] == made["prefix"]


def test_a_key_lifts_the_limit_that_an_anonymous_visitor_hits(api):
    client, *_ = api
    key = _make(client)["key"]
    anonymous = [_check(client).json()["data"]["status"] for _ in range(5)]
    assert anonymous[:3] == ["NOT_FOUND"] * 3 and anonymous[3] == "RATE_LIMITED"
    with_key = [_check(client, key).json()["data"]["status"] for _ in range(8)]
    assert "RATE_LIMITED" not in with_key  # the holder's own, higher limit
    assert _check(client, key).json()["data"]["status"] == "RATE_LIMITED"  # but it is still a limit


def test_a_wrong_or_revoked_key_is_refused_not_treated_as_anonymous(api):
    client, *_ = api
    made = _make(client)
    assert _check(client, "ddvs_not-a-real-key-at-all-0000000000000000000").status_code == 401
    assert _check(client, "something-else").status_code == 401
    assert client.delete(f"/api/v1/admin/system/api-keys/{made['id']}").status_code == 200
    assert _check(client, made["key"]).status_code == 401
    assert client.get("/api/v1/admin/system/api-keys").json()["data"]["keys"][0]["active"] is False


def test_checks_are_recorded_under_the_keys_name_and_counted(api, db):
    client, *_ = api
    made = _make(client, "Kigali HR Cloud")
    for _ in range(3):
        _check(client, made["key"])
    agents = {row.user_agent for row in db.query(VerificationLog).all() if row.user_agent and row.user_agent.startswith("api-key:")}
    assert agents == {"api-key:Kigali HR Cloud"}
    row = db.query(ApiKey).one()
    assert row.uses == 3 and row.last_used_at is not None
    assert client.get("/api/v1/admin/system/api-keys").json()["data"]["keys"][0]["uses"] == 3


def test_a_name_is_required_and_the_number_of_keys_is_capped(api, monkeypatch):
    client, *_ = api
    assert client.post("/api/v1/admin/system/api-keys", json={"name": "   "}).status_code in (400, 422)
    monkeypatch.setattr(api_keys, "MAX_ACTIVE_KEYS", 2)
    _make(client, "one")
    _make(client, "two")
    assert client.post("/api/v1/admin/system/api-keys", json={"name": "three"}).status_code == 400


def test_creating_and_revoking_are_in_the_audit_trail_without_the_key(api, db):
    client, _, admin, _ = api
    made = _make(client)
    client.delete(f"/api/v1/admin/system/api-keys/{made['id']}")
    entries = db.query(AuditLog).filter(AuditLog.actor_user_id == admin.id, AuditLog.action.like("api_key.%")).order_by(AuditLog.id).all()
    assert [entry.action for entry in entries] == ["api_key.created", "api_key.revoked"]
    assert all(made["key"] not in (entry.metadata_json or "") for entry in entries)


def test_only_the_platform_administrator_manages_keys(api):
    client, state, _, registrar = api
    made = _make(client)
    state["user"] = registrar
    assert client.get("/api/v1/admin/system/api-keys").status_code == 403
    assert client.post("/api/v1/admin/system/api-keys", json={"name": "x"}).status_code == 403
    assert client.delete(f"/api/v1/admin/system/api-keys/{made['id']}").status_code == 403


def test_revoking_something_that_does_not_exist_is_a_clean_404(api):
    client, *_ = api
    assert client.delete(f"/api/v1/admin/system/api-keys/{uuid.uuid4()}").status_code == 404
