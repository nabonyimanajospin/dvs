"""Students sharing one network (a campus, a computer lab) must not lock each other out of the portal."""
import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.api.v1.endpoints import student_portal
from app.main import app
from app.services.rate_limit import InMemoryRateLimiter


@pytest.fixture
def client(db, monkeypatch):
    # Fresh counters, so other tests' requests do not count against these.
    monkeypatch.setattr(student_portal, "_otp_request_limiter", InMemoryRateLimiter(max_requests=5, window_seconds=600))
    monkeypatch.setattr(student_portal, "_otp_request_ip_limiter", InMemoryRateLimiter(max_requests=60, window_seconds=600), raising=False)
    app.dependency_overrides[deps.get_db] = lambda: db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def _ask(client, email):
    return client.post("/api/v1/student-portal/otp/request", json={"email": email})


def test_many_students_on_one_network_can_each_ask_for_a_code(client):
    statuses = [_ask(client, f"student{i}@example.com").status_code for i in range(30)]
    assert statuses == [200] * 30


def test_one_email_cannot_be_asked_for_endlessly(client):
    statuses = [_ask(client, "same.person@example.com").status_code for _ in range(7)]
    assert statuses[:5] == [200] * 5
    assert statuses[5:] == [429, 429]


def test_one_network_is_still_capped_overall(client, monkeypatch):
    monkeypatch.setattr(student_portal, "_otp_request_ip_limiter", InMemoryRateLimiter(max_requests=3, window_seconds=600))
    statuses = [_ask(client, f"s{i}@example.com").status_code for i in range(5)]
    assert statuses == [200, 200, 200, 429, 429]
