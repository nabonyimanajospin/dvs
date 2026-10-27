"""People can see where they are signed in and end a session of their own, and only their own (real PostgreSQL)."""
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.database import get_db
from app.core.security import hash_password
from app.main import app
from app.models.enums import UserRole
from app.models.refresh_session import RefreshSession
from app.models.user import User
from app.services.refresh_session_service import describe_device

CHROME_WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
PASSWORD = "Password123!"


@pytest.fixture
def db_override(db):
    app.dependency_overrides[get_db] = lambda: db
    yield db
    app.dependency_overrides.clear()


def _user(db):
    user = User(email=f"sess-{uuid4().hex[:8]}@test.ac.rw", password_hash=hash_password(PASSWORD), role=UserRole.registrar, is_active=True)
    db.add(user)
    db.commit()
    return user


def _sign_in(user_agent, email):
    """A separate browser: its own cookie jar and its own sign-in."""
    browser = TestClient(app, headers={"user-agent": user_agent})
    response = browser.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200
    return browser


def _csrf(browser):
    return {"X-CSRF-Token": browser.cookies.get("csrf_token") or ""}


def test_device_labels_are_readable_and_empty_is_safe():
    assert describe_device(CHROME_WINDOWS) == "Chrome on Windows"
    assert describe_device(SAFARI_IPHONE) == "Safari on iPhone"
    assert describe_device("") == "Unknown device"
    assert describe_device(None) == "Unknown device"
    assert describe_device("curl/8.0") == "Browser"


def test_the_list_shows_each_device_and_marks_the_one_in_use(db_override):
    user = _user(db_override)
    laptop = _sign_in(CHROME_WINDOWS, user.email)
    _sign_in(SAFARI_IPHONE, user.email)

    sessions = laptop.get("/api/v1/auth/sessions").json()["data"]["sessions"]
    assert sorted(s["device"] for s in sessions) == ["Chrome on Windows", "Safari on iPhone"]
    assert [s["device"] for s in sessions if s["current"]] == ["Chrome on Windows"]
    assert all(s["signed_in_at"] and s["last_active_at"] for s in sessions)


def test_signing_out_another_device_ends_its_session_only(db_override):
    user = _user(db_override)
    laptop = _sign_in(CHROME_WINDOWS, user.email)
    phone = _sign_in(SAFARI_IPHONE, user.email)

    other = next(s for s in laptop.get("/api/v1/auth/sessions").json()["data"]["sessions"] if not s["current"])
    response = laptop.delete(f"/api/v1/auth/sessions/{other['id']}", headers=_csrf(laptop))
    assert response.status_code == 200

    remaining = laptop.get("/api/v1/auth/sessions").json()["data"]["sessions"]
    assert [s["device"] for s in remaining] == ["Chrome on Windows"]
    # The phone can no longer renew its session; the laptop can.
    assert phone.post("/api/v1/auth/refresh", json={}, headers=_csrf(phone)).status_code == 401
    assert laptop.post("/api/v1/auth/refresh", json={}, headers=_csrf(laptop)).status_code == 200


def test_sign_out_everywhere_else_keeps_this_device(db_override):
    user = _user(db_override)
    laptop = _sign_in(CHROME_WINDOWS, user.email)
    _sign_in(SAFARI_IPHONE, user.email)
    _sign_in("Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/127.0", user.email)

    response = laptop.post("/api/v1/auth/sessions/revoke-others", headers=_csrf(laptop))
    assert response.json()["data"]["signed_out"] == 2
    assert [s["device"] for s in laptop.get("/api/v1/auth/sessions").json()["data"]["sessions"]] == ["Chrome on Windows"]


def test_nobody_can_end_someone_elses_session(db_override):
    mine, theirs = _user(db_override), _user(db_override)
    me = _sign_in(CHROME_WINDOWS, mine.email)
    other = _sign_in(SAFARI_IPHONE, theirs.email)
    their_session = other.get("/api/v1/auth/sessions").json()["data"]["sessions"][0]

    response = me.delete(f"/api/v1/auth/sessions/{their_session['id']}", headers=_csrf(me))
    assert response.status_code == 404
    assert len(other.get("/api/v1/auth/sessions").json()["data"]["sessions"]) == 1  # still signed in
    assert me.delete(f"/api/v1/auth/sessions/{uuid4()}", headers=_csrf(me)).status_code == 404


def test_the_sessions_list_needs_a_sign_in(db_override):
    assert TestClient(app).get("/api/v1/auth/sessions").status_code == 401


def test_a_refresh_keeps_the_device_that_signed_in(db_override):
    user = _user(db_override)
    laptop = _sign_in(CHROME_WINDOWS, user.email)
    assert laptop.post("/api/v1/auth/refresh", json={}, headers=_csrf(laptop)).status_code == 200
    rows = db_override.query(RefreshSession).filter(RefreshSession.user_id == user.id).all()
    assert rows and all(row.user_agent == CHROME_WINDOWS for row in rows)
    assert [s["device"] for s in laptop.get("/api/v1/auth/sessions").json()["data"]["sessions"]] == ["Chrome on Windows"]
