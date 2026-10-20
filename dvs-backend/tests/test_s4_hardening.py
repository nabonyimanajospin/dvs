"""Hardening items from the endpoint audit (slice S4)."""
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api import deps
from app.api.v1.endpoints import documents as document_endpoints
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.outbox import EmailOutbox
from app.models.refresh_session import RefreshSession
from app.models.user import User
from app.services import verification_service
from app.services.refresh_session_service import issue_refresh_token

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def world(db):
    inst = Institution(
        name="Hardening University", code=f"HD{uuid.uuid4().hex[:4].upper()}", official_email="office@hardening.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    db.add(inst)
    db.flush()

    def make(role, tag, **extra):
        user = User(
            email=f"{tag}-{uuid.uuid4().hex[:6]}@hardening.test", password_hash="x", role=role,
            institution_id=inst.id, password_changed_at=NOW, **extra,
        )
        db.add(user)
        db.flush()
        user.institution = inst
        return user

    admin = make(UserRole.institution_admin, "admin", is_primary_admin=True)
    app.dependency_overrides[deps.get_db] = lambda: db
    try:
        yield {"db": db, "inst": inst, "admin": admin, "make": make}
    finally:
        app.dependency_overrides.clear()


def _as(user) -> TestClient:
    app.dependency_overrides[deps.get_current_user] = lambda: user
    return TestClient(app)


def _doc(w, status=DocumentStatus.active, signature="sig", tag="d"):
    doc = Document(
        public_document_id=f"{w['inst'].code}-{tag}-{uuid.uuid4().hex[:6]}", institution_id=w["inst"].id, holder_name="Holder",
        document_type="DEG", department="Science", issue_year=2026, status=status, qr_code_path="qr",
        created_by=w["admin"].id, signature=signature,
    )
    w["db"].add(doc)
    w["db"].flush()
    return doc


def _mail_to(db, address):
    return db.query(EmailOutbox).filter(EmailOutbox.recipient == address).all()


# -- Public checks no longer flood inboxes -----------------------------------------------------------------------

def test_a_good_check_does_not_email_the_institution(world, monkeypatch):
    monkeypatch.setattr(verification_service, "_issued_authenticity", lambda row, at: None)
    doc = _doc(world)
    assert verification_service.verify_document_and_log(world["db"], doc.public_document_id, "203.0.113.1", "t")["status"] == "VERIFIED"
    assert _mail_to(world["db"], "office@hardening.test") == []


def test_a_check_of_a_revoked_document_still_tells_the_institution(world, monkeypatch):
    monkeypatch.setattr(verification_service, "_issued_authenticity", lambda row, at: None)
    doc = _doc(world, status=DocumentStatus.revoked)
    verification_service.verify_document_and_log(world["db"], doc.public_document_id, "203.0.113.2", "t")
    assert len(_mail_to(world["db"], "office@hardening.test")) == 1


def test_one_tampered_document_raises_one_alert_per_hour_not_one_per_visitor(world, monkeypatch):
    from app.core.config import settings

    doc = _doc(world, signature=None)  # no signature: reported as tampered
    for ip in ("203.0.113.11", "203.0.113.12", "203.0.113.13"):
        assert verification_service.verify_document_and_log(world["db"], doc.public_document_id, ip, "t")["status"] == "TAMPERED"
    alerts = _mail_to(world["db"], settings.SUPPORT_EMAIL)
    assert len(alerts) == 1


def test_an_unfinished_document_looks_exactly_like_one_that_does_not_exist(world):
    pending = _doc(world, status=DocumentStatus.pending_approval, tag="pend")
    missing = verification_service.verify_document_and_log(world["db"], "HD-NO-SUCH-DOC", "203.0.113.20", "t")
    unfinished = verification_service.verify_document_and_log(world["db"], pending.public_document_id, "203.0.113.21", "t")
    assert unfinished["status"] == missing["status"] == "NOT_FOUND"
    assert "pending" not in unfinished["reason"].lower() and "approval" not in unfinished["reason"].lower()
    assert unfinished["reason"] == missing["reason"]


# -- A batch cannot be registered twice at once -------------------------------------------------------------------

def test_a_batch_already_being_registered_is_refused(world):
    from app.services.batch_service import register_batch

    batch = SimpleNamespace(status="registering")
    with pytest.raises(HTTPException) as refused:
        register_batch(world["db"], batch, world["admin"], terms_agreed=True)
    assert refused.value.status_code == 409


# -- Exports say what they leave out and reject what they cannot understand ---------------------------------------

def test_an_export_rejects_an_unknown_status_instead_of_exporting_everything(world):
    _doc(world)
    assert _as(world["admin"]).get("/api/v1/documents/export", params={"status": "nonsense"}).status_code == 400


def test_an_export_that_hits_the_row_limit_says_so(world, monkeypatch):
    monkeypatch.setattr(document_endpoints, "EXPORT_ROW_LIMIT", 2)
    for n in range(3):
        _doc(world, tag=f"e{n}")
    response = _as(world["admin"]).get("/api/v1/documents/export")
    assert response.status_code == 200
    assert response.headers["x-export-truncated"] == "true" and response.headers["x-export-row-limit"] == "2"
    assert len(response.text.strip().splitlines()) == 3  # header + 2 rows

    monkeypatch.setattr(document_endpoints, "EXPORT_ROW_LIMIT", 10)
    assert "x-export-truncated" not in _as(world["admin"]).get("/api/v1/documents/export").headers


# -- The public health page does not publish internals -----------------------------------------------------------

def test_public_health_does_not_include_database_pool_numbers():
    body = TestClient(app).get("/health/detailed").json()
    assert "db_pool" not in body and "status" in body and "checks" in body


# -- Signing out ends this device's session, not all of them ----------------------------------------------------

def test_logging_out_leaves_the_users_other_devices_signed_in(world):
    db, admin = world["db"], world["admin"]
    phone, laptop = issue_refresh_token(db, admin.id), issue_refresh_token(db, admin.id)
    client = TestClient(app)

    assert client.post("/api/v1/auth/logout", cookies={"refresh_token": phone}).status_code == 200
    live = db.query(RefreshSession).filter(RefreshSession.user_id == admin.id, RefreshSession.revoked_at.is_(None)).count()
    assert live == 1  # the laptop is still signed in

    assert client.post("/api/v1/auth/logout", cookies={"refresh_token": laptop}).status_code == 200
    assert db.query(RefreshSession).filter(RefreshSession.user_id == admin.id, RefreshSession.revoked_at.is_(None)).count() == 0


def test_changing_the_password_still_ends_every_session(world, monkeypatch):
    from app.core.security import hash_password
    from app.services.billing_service import seed_subscription_plans

    db, admin = world["db"], world["admin"]
    seed_subscription_plans(db)  # the sign-in response describes the institution's plan
    admin.password_hash = hash_password("Current-Pass-123")
    db.flush()
    issue_refresh_token(db, admin.id), issue_refresh_token(db, admin.id)
    response = _as(admin).post(
        "/api/v1/auth/change-password", json={"current_password": "Current-Pass-123", "new_password": "A-Brand-New-Pass-1"},
    )
    assert response.status_code == 200, response.text
    old = db.query(RefreshSession).filter(RefreshSession.user_id == admin.id, RefreshSession.revoked_at.is_(None)).count()
    assert old == 1  # only the session created for the new password


# -- One password rule everywhere --------------------------------------------------------------------------------

def test_new_passwords_must_be_ten_characters_everywhere(world):
    from app.core.security import hash_password

    admin = world["admin"]
    admin.password_hash = hash_password("Current-Pass-123")
    world["db"].flush()
    client = _as(admin)
    short = client.post("/api/v1/auth/change-password", json={"current_password": "Current-Pass-123", "new_password": "short-123"})
    assert short.status_code == 422
    assert TestClient(app).post("/api/v1/auth/reset-password", json={"token": "x" * 20, "new_password": "short-123"}).status_code == 422


# -- Everyone who can act is told, not only the institution's mailbox --------------------------------------------

def test_a_revocation_request_is_sent_to_every_admin_and_the_institution_mailbox(world):
    from app.services.document_service import request_revoke_document_record

    second_admin = world["make"](UserRole.institution_admin, "second")
    inactive_admin = world["make"](UserRole.institution_admin, "off", is_active=False)
    registrar = world["make"](UserRole.registrar, "maker")
    doc = _doc(world)
    request_revoke_document_record(world["db"], registrar, doc.public_document_id, "Issued in error")

    recipients = {row.recipient for row in world["db"].query(EmailOutbox).all()}
    assert {"office@hardening.test", world["admin"].email, second_admin.email} <= recipients
    assert inactive_admin.email not in recipients and registrar.email not in recipients
