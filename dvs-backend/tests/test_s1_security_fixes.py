"""Security fixes from the endpoint audit (slice S1). One section per fix."""
import asyncio

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints import auth as auth_endpoints
from app.core.config import settings


# -- Google sign-in is off unless this server's own client id is configured --------------------------------

def test_google_sign_in_refuses_when_no_client_id_is_configured(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "")

    class _NoNetwork:
        def __init__(self, *args, **kwargs):
            raise AssertionError("must not call Google when sign-in is not configured")

    monkeypatch.setattr(auth_endpoints.httpx, "AsyncClient", _NoNetwork)
    with pytest.raises(HTTPException) as refused:
        asyncio.run(auth_endpoints._verify_google_token("any-token"))
    assert refused.value.status_code == 503


def test_google_token_made_for_another_app_is_rejected(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "our-client-id")

    class _Response:
        status_code = 200
        text = ""

        def json(self):
            return {"aud": "someone-elses-app", "email": "victim@example.com", "email_verified": "true"}

    class _Client:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def get(self, *args, **kwargs):
            return _Response()

    monkeypatch.setattr(auth_endpoints.httpx, "AsyncClient", _Client)
    with pytest.raises(HTTPException) as refused:
        asyncio.run(auth_endpoints._verify_google_token("token-from-another-site"))
    assert refused.value.status_code == 401


# -- Fixtures shared by the sections below ------------------------------------------------------------------

import uuid
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def client(db):
    app.dependency_overrides[deps.get_db] = lambda: db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def _institution(db, code=None):
    code = code or f"S1{uuid.uuid4().hex[:4].upper()}"
    inst = Institution(
        name=f"Institution {code}", code=code, official_email=f"{code.lower()}@s1.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    db.add(inst)
    db.flush()
    return inst


def _user(db, role, inst=None, tag="u", **extra):
    user = User(
        email=f"{tag}-{uuid.uuid4().hex[:6]}@s1.test", password_hash="x", role=role,
        institution_id=inst.id if inst else None, password_changed_at=NOW, **extra,
    )
    db.add(user)
    db.flush()
    return user


def _as(user):
    app.dependency_overrides[deps.get_current_user] = lambda: user


# -- The audit entry for enabling or disabling a platform user is kept --------------------------------------

def test_disabling_a_platform_user_keeps_its_audit_entry(client, db):
    inst = _institution(db)
    admin = _user(db, UserRole.super_admin, tag="root")
    staff = _user(db, UserRole.registrar, inst, tag="staff")
    _as(admin)

    response = client.post(f"/api/v1/admin/platform-users/{staff.id}/toggle-active")
    assert response.status_code == 200 and response.json()["data"]["is_active"] is False

    # Nothing may be left waiting in the session: a pending audit row is rolled back when the request ends.
    assert [row for row in db.new if isinstance(row, AuditLog)] == []
    entry = db.query(AuditLog).filter(AuditLog.action == "admin.user.deactivated", AuditLog.target_id == str(staff.id)).one()
    assert entry.actor_user_id == admin.id


def test_the_two_toggle_routes_protect_the_same_accounts(client, db):
    admin = _user(db, UserRole.super_admin, tag="root")
    other_super = _user(db, UserRole.super_admin, tag="root2")
    gone = _user(db, UserRole.registrar, _institution(db), tag="gone", deleted_at=NOW)
    _as(admin)

    assert client.post(f"/api/v1/admin/platform-users/{other_super.id}/toggle-active").status_code == 400
    assert client.post(f"/api/v1/admin/platform-users/{gone.id}/toggle-active").status_code == 404


# -- Custom document ids cannot collide with routes or borrow another institution's name -------------------

from types import SimpleNamespace

from app.services.document_service import _resolve_public_document_id


def _actor_of(inst):
    return SimpleNamespace(institution_id=inst.id, institution=inst)


@pytest.mark.parametrize("bad_id", [
    "ACME/pdf", "ACME/2026/revoke", "ACME/approve", "ACME/otp/verify", "ACME/history", "ACME/dispute",
    "ACME/qr", "ACME/download", "ACME/source-file", "ACME/revoke-decision", "ACME/PDF",
])
def test_a_custom_id_may_not_end_in_a_route_word(db, bad_id):
    inst = _institution(db, "ACME")
    with pytest.raises(HTTPException) as refused:
        _resolve_public_document_id(db, _actor_of(inst), "DEG", 2026, bad_id)
    assert refused.value.status_code == 422
    assert "reserved" in refused.value.detail.lower()


@pytest.mark.parametrize("bad_id", ["/ACME/1", "ACME/1/", "ACME//1", "ACME/../1"])
def test_a_custom_id_may_not_have_empty_or_dot_segments(db, bad_id):
    inst = _institution(db, "ACME")
    with pytest.raises(HTTPException) as refused:
        _resolve_public_document_id(db, _actor_of(inst), "DEG", 2026, bad_id)
    assert refused.value.status_code == 422


def test_a_custom_id_may_not_start_with_another_institutions_code(db):
    real = _institution(db, "DTC")
    impostor = _institution(db, "EVIL")
    for borrowed in ("DTC-DIP-2026-000001", "dtc/2026/1", "DTC_77"):
        with pytest.raises(HTTPException) as refused:
            _resolve_public_document_id(db, _actor_of(impostor), "DIP", 2026, borrowed)
        assert refused.value.status_code == 422
        assert "another institution" in refused.value.detail.lower()
    # The institution itself may of course use its own code.
    assert _resolve_public_document_id(db, _actor_of(real), "DIP", 2026, "DTC-DIP-2026-000001") == "DTC-DIP-2026-000001"


def test_ordinary_custom_ids_with_slashes_still_work(db):
    inst = _institution(db, "ACME")
    assert _resolve_public_document_id(db, _actor_of(inst), "DEG", 2026, "ACME/2026/00417") == "ACME/2026/00417"
    assert _resolve_public_document_id(db, _actor_of(inst), "DEG", 2026, "Graduation-Class-2026-17") == "Graduation-Class-2026-17"


# -- Documents past their end date really become expired ----------------------------------------------------

from datetime import timedelta

from app.models.document import Document
from app.models.enums import DocumentStatus
from app.services.document_expiry import expire_due_documents


def _document(db, inst, creator, status=DocumentStatus.active, expires_at=None, tag="d"):
    doc = Document(
        public_document_id=f"{inst.code}-DOC-{tag}-{uuid.uuid4().hex[:6]}", institution_id=inst.id,
        holder_name="Holder", document_type="DEG", department="Science", issue_year=2026, status=status,
        qr_code_path="qr", created_by=creator.id, expires_at=expires_at,
    )
    db.add(doc)
    db.flush()
    return doc


def test_only_active_documents_past_their_end_date_expire(db):
    inst = _institution(db)
    admin = _user(db, UserRole.institution_admin, inst)
    late = _document(db, inst, admin, expires_at=NOW - timedelta(days=1), tag="late")
    soon = _document(db, inst, admin, expires_at=NOW + timedelta(days=30), tag="soon")
    forever = _document(db, inst, admin, expires_at=None, tag="forever")
    revoked = _document(db, inst, admin, status=DocumentStatus.revoked, expires_at=NOW - timedelta(days=5), tag="rev")
    pending = _document(db, inst, admin, status=DocumentStatus.pending_approval, expires_at=NOW - timedelta(days=5), tag="pend")

    assert expire_due_documents(db) == 1
    db.refresh(late), db.refresh(soon), db.refresh(forever), db.refresh(revoked), db.refresh(pending)
    assert late.status == DocumentStatus.expired
    assert (soon.status, forever.status) == (DocumentStatus.active, DocumentStatus.active)
    assert revoked.status == DocumentStatus.revoked  # a revoked credential stays revoked, not "expired"
    assert pending.status == DocumentStatus.pending_approval


def test_expiry_is_recorded_once_and_is_repeatable(db):
    inst = _institution(db)
    admin = _user(db, UserRole.institution_admin, inst)
    late = _document(db, inst, admin, expires_at=NOW - timedelta(hours=2), tag="late")

    assert expire_due_documents(db) == 1
    assert expire_due_documents(db) == 0
    entries = db.query(AuditLog).filter(AuditLog.action == "document.expired", AuditLog.target_id == late.public_document_id).all()
    assert len(entries) == 1 and entries[0].actor_role == "system"
    assert [row for row in db.new if isinstance(row, AuditLog)] == []  # committed, not left pending


def test_the_expiry_job_is_scheduled():
    from app.services import scheduler

    scheduler.start_scheduler()
    try:
        assert "document_expire" in [job.id for job in scheduler._scheduler.get_jobs()]
    finally:
        scheduler.stop_scheduler()


# -- Resetting someone's password ends their old sessions, spares the primary admin, and is honest ----------

from app.core.security import create_access_token
from app.models.refresh_session import RefreshSession
from app.services import institution_user_service


def _admin_world(db):
    inst = _institution(db)
    primary = _user(db, UserRole.institution_admin, inst, tag="primary", is_primary_admin=True)
    second = _user(db, UserRole.institution_admin, inst, tag="second")
    registrar = _user(db, UserRole.registrar, inst, tag="registrar")
    return inst, primary, second, registrar


def test_reset_ends_the_old_sessions_of_the_person(client, db, monkeypatch):
    monkeypatch.setattr(institution_user_service, "send_new_user_welcome", lambda **kwargs: None)
    _inst, primary, _second, registrar = _admin_world(db)
    old_token = create_access_token(str(registrar.id))
    db.add(RefreshSession(id=uuid.uuid4(), user_id=registrar.id, family_id=uuid.uuid4(), expires_at=NOW + timedelta(days=3)))
    db.flush()

    _as(primary)
    assert client.post(f"/api/v1/institutions/users/{registrar.id}/reset-password").status_code == 200

    db.refresh(registrar)
    assert registrar.must_change_password is True
    assert registrar.password_changed_at is not None  # the cut-off that kills tokens issued before the reset
    assert db.query(RefreshSession).filter(RefreshSession.user_id == registrar.id, RefreshSession.revoked_at.is_(None)).count() == 0

    app.dependency_overrides.pop(deps.get_current_user)
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {old_token}"}).status_code == 401


def test_only_a_super_admin_can_reset_the_primary_admin(client, db, monkeypatch):
    monkeypatch.setattr(institution_user_service, "send_new_user_welcome", lambda **kwargs: None)
    _inst, primary, second, _registrar = _admin_world(db)
    _as(second)
    refused = client.post(f"/api/v1/institutions/users/{primary.id}/reset-password")
    assert refused.status_code == 403
    db.refresh(primary)
    assert primary.must_change_password is False


def test_the_response_says_when_the_email_could_not_be_sent(client, db, monkeypatch):
    def broken(**kwargs):
        raise RuntimeError("smtp down")

    monkeypatch.setattr(institution_user_service, "send_new_user_welcome", broken)
    _inst, primary, _second, registrar = _admin_world(db)
    _as(primary)

    reset = client.post(f"/api/v1/institutions/users/{registrar.id}/reset-password")
    assert reset.status_code == 200
    assert reset.json()["data"]["email_sent"] is False
    assert "could not be sent" in reset.json()["data"]["message"]

    created = client.post("/api/v1/institutions/users", json={"email": "new.person@gmail.com", "role": "registrar"})
    assert created.status_code == 200
    assert created.json()["data"]["email_sent"] is False and "could not be sent" in created.json()["data"]["message"]
    assert db.query(User).filter(User.email == "new.person@gmail.com").one().must_change_password is True


def test_the_response_says_when_the_email_was_sent(client, db, monkeypatch):
    sent = []
    monkeypatch.setattr(institution_user_service, "send_new_user_welcome", lambda **kwargs: sent.append(kwargs["to_email"]))
    _inst, primary, _second, registrar = _admin_world(db)
    _as(primary)
    reset = client.post(f"/api/v1/institutions/users/{registrar.id}/reset-password")
    assert reset.json()["data"]["email_sent"] is True and sent == [registrar.email]
    assert "temp_password" not in reset.text  # never returned to the caller


def test_a_new_staff_email_must_look_like_an_email(client, db):
    _inst, primary, _second, _registrar = _admin_world(db)
    _as(primary)
    for bad in ("not-an-email", "a@b", "two words@x.com"):
        assert client.post("/api/v1/institutions/users", json={"email": bad, "role": "registrar"}).status_code == 422


# -- Login does not reveal which emails exist or have applied -----------------------------------------------

from app.core.security import hash_password
from app.models.enums import InstitutionStatus as _Status


def test_login_does_the_same_password_work_for_an_unknown_email(client, db, monkeypatch):
    calls = []
    real = auth_endpoints.verify_password
    monkeypatch.setattr(auth_endpoints, "verify_password", lambda plain, hashed: calls.append(1) or real(plain, hashed))

    response = client.post("/api/v1/auth/login", json={"email": "nobody.here@gmail.com", "password": "whatever-123"})
    assert response.status_code == 401
    assert calls, "an unknown email must cost the same time as a wrong password, so timing gives nothing away"


def _applicant(db, status=_Status.pending, password="Applicant-Pass-1"):
    inst = Institution(
        name="Applicant College", code=f"AP{uuid.uuid4().hex[:4].upper()}", official_email=f"apply.{uuid.uuid4().hex[:8]}@gmail.com",
        status=status, pending_password_hash=hash_password(password),
    )
    db.add(inst)
    db.flush()
    return inst


def test_application_status_is_shown_only_to_someone_who_knows_the_applications_password(client, db):
    inst = _applicant(db)

    stranger = client.post("/api/v1/auth/login", json={"email": inst.official_email, "password": "guess-guess-1"})
    assert stranger.status_code == 401
    assert stranger.json()["error"]["message"] == "Invalid email or password"

    applicant = client.post("/api/v1/auth/login", json={"email": inst.official_email, "password": "Applicant-Pass-1"})
    assert applicant.status_code == 403
    assert "under review" in applicant.json()["error"]["message"]


def test_an_application_that_needs_information_tells_the_applicant_what_to_do(client, db):
    inst = _applicant(db, status=_Status.needs_info)
    reply = client.post("/api/v1/auth/login", json={"email": inst.official_email, "password": "Applicant-Pass-1"})
    assert reply.status_code == 403 and "additional information" in reply.json()["error"]["message"]
