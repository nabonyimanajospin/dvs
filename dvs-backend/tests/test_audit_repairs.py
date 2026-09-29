"""Regression evidence for docs/PROJECT-AUDIT.md (September 15).

HTTP authorization uses real SQLite rows; external object bytes are controlled.
PostgreSQL concurrency and real PDF parsing run separately in integration/.
"""
import hashlib
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.deps import get_current_student_email, get_current_user
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import ALGORITHM
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.services import artifact_access, document_service, verification_service
from app.services.invoice_service import generate_invoice_html


@pytest.fixture
def audit_http(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        own = Institution(id=uuid4(), name="Own", code="OWN", official_email="own@example.test",
                          status=InstitutionStatus.approved, terms_agreed_at=datetime.now(timezone.utc))
        other = Institution(id=uuid4(), name="Other", code="OTHER", official_email="other@example.test",
                            status=InstitutionStatus.approved)
        db.add_all([own, other])
        db.commit()
        actor = SimpleNamespace(id=uuid4(), role=UserRole.institution_admin,
                                institution_id=own.id, institution=own,
                                password_changed_at=datetime.now(timezone.utc))
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[get_current_user] = lambda: actor
        app.dependency_overrides[get_current_student_email] = lambda: "holder@example.test"
        client = TestClient(app, raise_server_exceptions=False)
        try:
            yield client, db, actor, own, other
        finally:
            client.close()
            app.dependency_overrides.clear()
    engine.dispose()


def test_invoice_rejects_other_tenant(audit_http):
    client, _, _, _, other = audit_http
    assert client.get(f"/api/v1/admin/payments/institutions/{other.id}/invoice").status_code == 404


@pytest.mark.parametrize("role,foreign,expected", [
    (UserRole.institution_admin, False, 200),
    (UserRole.registrar, False, 403),
    (UserRole.super_admin, True, 200),
])
def test_invoice_role_and_tenant_matrix(audit_http, role, foreign, expected):
    client, _, actor, own, other = audit_http
    actor.role = role
    target = other if foreign else own
    with patch("app.services.invoice_service.billing_details_configured", return_value=True):
        assert client.get(f"/api/v1/admin/payments/institutions/{target.id}/invoice").status_code == expected


def test_invoice_denies_suspended_institution(audit_http):
    client, db, _, own, _ = audit_http
    own.status = InstitutionStatus.suspended
    db.commit()
    assert client.get(f"/api/v1/admin/payments/institutions/{own.id}/invoice").status_code == 403


def test_invoice_escapes_stored_html():
    institution = SimpleNamespace(id=uuid4(), name='<img src=x onerror="alert(1)">',
                                  code="A&B", official_email="owner@example.test", selected_tier="starter")
    with patch("app.services.invoice_service.billing_details_configured", return_value=True):
        html = generate_invoice_html(institution)
    assert "<img src=x" not in html
    assert "&lt;img" in html
    assert "A&amp;B" in html


@pytest.mark.parametrize("route", ["documents/DOC-1/download", "student-portal/documents/DOC-1/pdf"])
@pytest.mark.parametrize("issue,expected", [("valid", 200), ("changed", 409), ("missing_hash", 409),
                                           ("revoked", 403), ("suspended", 403), ("unavailable", 503)])
def test_authenticated_pdf_trust_gate(audit_http, monkeypatch, route, issue, expected):
    client, db, actor, own, _ = audit_http
    content = b"registered stamped bytes"
    document = Document(public_document_id="DOC-1", institution_id=own.id, holder_name="Holder",
                        holder_email="holder@example.test", document_type="DEG", department="CS",
                        issue_year=2026, qr_code_path="qr.png", created_by=actor.id,
                        stamped_pdf_key="doc.pdf", stamped_file_sha256=hashlib.sha256(content).hexdigest(),
                        status=DocumentStatus.revoked if issue == "revoked" else DocumentStatus.active)
    if issue == "missing_hash":
        document.stamped_file_sha256 = None
    if issue == "suspended":
        own.status = InstitutionStatus.suspended
    db.add(document)
    db.commit()
    backend = MagicMock()
    backend.read.return_value = b"replaced bytes" if issue == "changed" else content
    if issue == "unavailable":
        backend.read.side_effect = OSError("offline")
    monkeypatch.setattr("app.services.storage.storage", lambda: backend)
    monkeypatch.setattr("app.api.v1.endpoints.student_portal.storage", lambda: backend)
    response = client.get(f"/api/v1/{route}")
    assert response.status_code == expected, response.text
    if expected == 200:
        assert response.content == content
        assert response.headers["cache-control"] == "no-store"


def test_approval_rejects_replaced_source_before_signing(monkeypatch):
    monkeypatch.setattr("app.services.billing_service.assert_can_issue_document", lambda *args: None)
    inst = SimpleNamespace(id=uuid4(), status=InstitutionStatus.approved, terms_agreed_at=datetime.now(timezone.utc))
    actor = SimpleNamespace(id=uuid4(), role=UserRole.institution_admin, institution=inst, institution_id=inst.id)
    row = SimpleNamespace(status=DocumentStatus.pending_approval, created_by=uuid4(), institution_id=inst.id,
                          file_object_key="source.pdf", file_sha256=hashlib.sha256(b"original").hexdigest())
    db = MagicMock()
    q = MagicMock()
    db.query.return_value = q
    q.filter.return_value = q
    q.with_for_update.return_value = q
    q.first.side_effect = [row, inst]
    backend = MagicMock()
    backend.read.return_value = b"replaced"
    monkeypatch.setattr(document_service, "storage", lambda: backend)
    stamp = MagicMock()
    monkeypatch.setattr(document_service, "_stamp_pdf_or_raise", stamp)
    with pytest.raises(HTTPException) as exc:
        document_service.approve_document_record(db, actor, "DOC-1")
    assert exc.value.status_code == 409
    stamp.assert_not_called()
    db.commit.assert_not_called()


@pytest.mark.parametrize("missing", ["exp", "iat"])
def test_signed_access_token_must_have_lifetime_claims(missing):
    claims = {"sub": "holder:holder@example.test", "type": "access",
              "iat": datetime.now(timezone.utc).timestamp(),
              "exp": datetime.now(timezone.utc) + timedelta(minutes=5)}
    del claims[missing]
    token = jwt.encode(claims, settings.SECRET_KEY, algorithm=ALGORITHM)
    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/api/v1/student-portal/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


def test_warm_verification_cache_cannot_bypass_live_lookup(monkeypatch):
    db = MagicMock()
    db.query.return_value.options.return_value.filter.return_value.first.return_value = None
    monkeypatch.setattr(verification_service, "get_cached_verification", lambda _: {
        "status": "VERIFIED", "public_document_id": "DOC-1"})
    monkeypatch.setattr(verification_service, "_cached_result_still_authoritative", lambda *_: True)
    result = verification_service.verify_document_and_log(db, "DOC-1", "127.0.0.1", None)
    assert result["status"] == "NOT_FOUND"


def test_argon2_passwords_not_truncated_at_72_chars():
    from app.core.security import hash_password, verify_password
    base_prefix = "A" * 72
    pass1 = base_prefix + "secret1"
    pass2 = base_prefix + "secret2"
    h1 = hash_password(pass1)
    assert verify_password(pass1, h1) is True
    assert verify_password(pass2, h1) is False


def test_seed_super_admin_forced_recovery_revokes_sessions(monkeypatch):
    from app.main import _seed_super_admin
    from app.models.user import User

    mock_db = MagicMock()
    existing_user = User(
        email=settings.SUPER_ADMIN_EMAIL.lower(),
        password_hash="old_hash",
        role=UserRole.super_admin,
    )
    mock_db.query.return_value.filter.return_value.first.return_value = existing_user
    monkeypatch.setattr("app.main.SessionLocal", lambda: mock_db)
    monkeypatch.setattr(settings, "FORCE_SUPER_ADMIN_PASSWORD_RESET", True)

    revoked = []
    monkeypatch.setattr("app.services.refresh_session_service.revoke_user_sessions", lambda db, uid: revoked.append(uid))

    _seed_super_admin()
    assert len(revoked) == 1
    assert existing_user.password_changed_at is not None


def test_invalid_content_length_header_returns_400():
    with TestClient(app) as client:
        response = client.post("/api/v1/auth/login", headers={"Content-Length": "not-a-number"})
        assert response.status_code == 400
        assert "Invalid Content-Length" in response.json()["detail"]

        response_negative = client.post("/api/v1/auth/login", headers={"Content-Length": "-10"})
        assert response_negative.status_code == 400


def test_excessive_content_length_header_returns_413():
    with TestClient(app) as client:
        response = client.post("/api/v1/auth/login", headers={"Content-Length": str(60 * 1024 * 1024)})
        assert response.status_code == 413
        assert "Payload too large" in response.json()["detail"]
