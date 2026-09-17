import uuid
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.admin_service import (
    revoke_institution_key,
    rotate_institution_key,
)
from app.services.signing import (
    ensure_institution_signing_keys,
    revoke_institution_signing_key,
    rotate_institution_signing_key,
    sign_document_for_institution,
)


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def _mock_super_admin():
    return User(
        id=uuid.uuid4(),
        email="super@dvs.rw",
        role=UserRole.super_admin,
        is_active=True,
        password_changed_at=datetime.now(timezone.utc),
    )


def _mock_institution(status=InstitutionStatus.approved):
    inst_id = uuid.uuid4()
    inst = Institution(
        id=inst_id,
        name="Key Governance Institute",
        code="KGI",
        official_email="kgi@test.rw",
        status=status,
        terms_agreed_at=datetime.now(timezone.utc),
    )
    return inst


def test_ensure_and_rotate_institution_signing_keys():
    db = MagicMock()
    inst = _mock_institution()

    # Step 1: Ensure initial key pair
    ensure_institution_signing_keys(db, inst)
    initial_pub = inst.signing_public_key_pem
    assert initial_pub is not None
    assert inst.signing_key_state == "active"

    # Step 2: Rotate key
    new_pub = rotate_institution_signing_key(db, inst)
    assert new_pub != initial_pub
    assert inst.signing_key_state == "active"
    assert initial_pub in inst.retired_public_keys


def test_revoke_signing_key_blocks_further_signing():
    db = MagicMock()
    inst = _mock_institution()
    ensure_institution_signing_keys(db, inst)

    # Revoke the signing key
    revoke_institution_signing_key(db, inst, reason="Key compromised in unauthorized transfer")
    assert inst.signing_key_state == "revoked"
    assert inst.signing_key_retired_at is not None

    # Attempting to sign a document under a revoked key must fail with ValueError
    with pytest.raises(ValueError) as exc_info:
        sign_document_for_institution(
            db=db,
            institution=inst,
            public_document_id="KGI-DEG-2026-0001",
            holder_name="Alice",
            document_type="DEG",
            department="IT",
            issue_year=2026,
        )
    assert "revoked" in str(exc_info.value).lower()


@patch("app.services.admin_service.write_audit_log")
def test_admin_rotate_key_endpoint(mock_audit, client):
    admin = _mock_super_admin()
    inst = _mock_institution()
    inst_id = inst.id

    mock_db = MagicMock()
    mock_db.query().filter().first.return_value = inst

    def mock_get_db():
        yield mock_db

    app.dependency_overrides[deps_module.get_db] = mock_get_db
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin

    try:
        response = client.post(
            f"/api/v1/admin/institutions/{inst_id}/rotate-key",
            json={"reason": "Annual cryptographic rotation"},
        )
        assert response.status_code == 200
        data = response.json()["data"]
        assert data["status"] == "rotated"
        assert data["signing_key_state"] == "active"
        assert data["signing_public_key_pem"] is not None
    finally:
        app.dependency_overrides.clear()


@patch("app.services.admin_service.write_audit_log")
def test_admin_revoke_key_endpoint(mock_audit, client):
    admin = _mock_super_admin()
    inst = _mock_institution()
    inst_id = inst.id

    mock_db = MagicMock()
    mock_db.query().filter().first.return_value = inst

    def mock_get_db():
        yield mock_db

    app.dependency_overrides[deps_module.get_db] = mock_get_db
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin

    try:
        response = client.post(
            f"/api/v1/admin/institutions/{inst_id}/revoke-key",
            json={"reason": "Security incident: suspected private key leak"},
        )
        assert response.status_code == 200
        data = response.json()["data"]
        assert data["status"] == "revoked"
        assert data["signing_key_state"] == "revoked"
    finally:
        app.dependency_overrides.clear()
