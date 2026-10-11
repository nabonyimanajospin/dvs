"""Regression tests for P0/P1 hardening changes."""

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.main import app
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.services.admin_service import approve_institution
from app.services.document_service import resolve_dispute_record
from app.services.verification_service import _mask_name, verify_document_and_log
from app.models.enums import DocumentStatus as DS


def test_mask_name_obscures_holder_identity():
    assert _mask_name("Jean Pierre") == "J*** P*****"
    assert _mask_name("A") == "A"


def test_approve_institution_rejects_non_pending():
    db = MagicMock()
    inst = SimpleNamespace(id=uuid4(), status=InstitutionStatus.approved, pending_password_hash=None)
    db.query.return_value.filter.return_value.first.return_value = inst
    actor = SimpleNamespace(id=uuid4(), role=UserRole.super_admin)

    with pytest.raises(HTTPException) as exc:
        approve_institution(db, inst.id, actor)
    assert exc.value.status_code == 400


def test_resolve_dispute_clears_revoke_metadata():
    row = SimpleNamespace(
        public_document_id="DOC-1",
        status=DocumentStatus.disputed,
        revoke_reason="Fraud",
        revoked_at=datetime.now(timezone.utc),
        last_modified_at=None,
        last_modified_by=None,
    )
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = row
    actor = SimpleNamespace(id=uuid4(), role=UserRole.super_admin)

    with patch("app.services.document_service.write_audit_log"), patch(
        "app.services.document_service.invalidate_verify_cache"
    ):
        resolve_dispute_record(db, "DOC-1", actor, "Resolved")

    assert row.status == DocumentStatus.active
    assert row.revoke_reason is None
    assert row.revoked_at is None


def test_suspended_institution_blocks_document_create():
    from app.services.document_service import create_document_record

    inst = SimpleNamespace(
        id=uuid4(),
        code="AUCA",
        status=InstitutionStatus.suspended,
        name="Test University",
        has_students=True,
    )
    actor = SimpleNamespace(
        id=uuid4(),
        role=UserRole.registrar,
        institution_id=inst.id,
        institution=inst,
    )
    db = MagicMock()

    with pytest.raises(HTTPException) as exc:
        create_document_record(
            db=db,
            actor=actor,
            holder_name="Jean Pierre",
            document_type="DEG",
            department="CS",
            issue_year=2026,
            grade_class="First",
            source_file=None,
        )
    assert exc.value.status_code == 403


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_institution_registration_rate_limit(client, monkeypatch):
    from app.api.v1.endpoints import institutions as institutions_endpoints

    limiter = MagicMock()
    limiter.allow_request.return_value = False
    monkeypatch.setattr(institutions_endpoints, "_registration_limiter", limiter)

    response = client.post(
        "/api/v1/institutions/request",
        json={
            "name": "Test University",
            "code": "TST",
            "official_email": "admin@test.ac.rw",
            "password": "ChangeThisNow123!",
            "institution_type": "University",
            "registration_number": "RTB/ACCRED/2024/0912",
            "accreditation_body": "Rwanda TVET Board",
            "phone_number": "+250788123456",
            "physical_address": "Kigali, Gasabo",
            "applicant_name": "Jean Test",
        },
    )
    assert response.status_code == 429


def test_compliant_guard_blocks_unchanged_password():
    inst = SimpleNamespace(id=uuid4(), terms_agreed_at=datetime.now(timezone.utc))
    user = SimpleNamespace(
        id=uuid4(),
        role=UserRole.registrar,
        institution_id=inst.id,
        institution=inst,
        password_changed_at=None,
    )
    db = MagicMock()

    with pytest.raises(HTTPException) as exc:
        deps_module.require_compliant_institution_user(user=user, db=db)
    assert exc.value.status_code == 403
    assert "Password change required" in exc.value.detail


def test_compliant_guard_blocks_admin_without_terms():
    inst = SimpleNamespace(id=uuid4(), terms_agreed_at=None)
    user = SimpleNamespace(
        id=uuid4(),
        role=UserRole.institution_admin,
        institution_id=inst.id,
        institution=None,
        password_changed_at=datetime.now(timezone.utc),
    )
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = inst

    with pytest.raises(HTTPException) as exc:
        deps_module.require_compliant_institution_user(user=user, db=db)
    assert exc.value.status_code == 403
    assert "Terms acceptance required" in exc.value.detail


def test_self_registered_institution_admin_skips_forced_password_change():
    inst = SimpleNamespace(id=uuid4(), terms_agreed_at=datetime.now(timezone.utc))
    user = SimpleNamespace(
        id=uuid4(),
        email="admin@school.ac.rw",
        role=UserRole.institution_admin,
        institution_id=inst.id,
        institution=inst,
        password_changed_at=None,
    )
    db = MagicMock()

    assert deps_module.require_password_changed_institution_user(user=user) is user
    assert deps_module.require_compliant_institution_user(user=user, db=db) is user

    from app.services.user_profile import build_current_user_payload

    payload = build_current_user_payload(db, user)
    assert payload["must_change_password"] is False


def test_registrar_still_requires_password_change():
    inst = SimpleNamespace(id=uuid4(), terms_agreed_at=datetime.now(timezone.utc))
    user = SimpleNamespace(
        id=uuid4(),
        role=UserRole.registrar,
        institution_id=inst.id,
        institution=inst,
        password_changed_at=None,
    )

    with pytest.raises(HTTPException) as exc:
        deps_module.require_password_changed_institution_user(user=user)
    assert exc.value.status_code == 403


def test_security_alerts_endpoint(client):
    from app.api.v1.endpoints import admin as admin_endpoints

    admin_user = SimpleNamespace(role=UserRole.super_admin, id=uuid4())
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin_user

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.count.return_value = 0
    db.query.return_value = q

    def _db_gen():
        yield db

    app.dependency_overrides[admin_endpoints.get_db] = _db_gen

    with patch.object(
        admin_endpoints,
        "_verify_audit_chain_service",
        return_value={"integrity_ok": True, "protected_ok": True, "ok": True, "entries_checked": 10, "message": "ok"},
    ):
        response = client.get("/api/v1/admin/security-alerts")

    app.dependency_overrides.clear()
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["audit_chain"]["ok"] is True
    assert body["data"]["audit_chain"]["entries_checked"] == 10
    assert body["data"]["failed_logins_today"] == 0


def test_dispute_contact_email_must_match_holder():
    from app.services.document_service import _validate_dispute_contact_email

    row = SimpleNamespace(
        holder_email="holder@example.com",
        student=None,
    )
    _validate_dispute_contact_email(row, "holder@example.com")

    with pytest.raises(HTTPException) as exc:
        _validate_dispute_contact_email(row, "wrong@example.com")
    assert exc.value.status_code == 403
