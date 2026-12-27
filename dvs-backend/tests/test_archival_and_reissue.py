import uuid
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.user import User
from app.services.admin_service import (
    archive_institution,
    list_archived_institutions,
)
from app.services.document_service import reissue_document_record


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


def _mock_staff_user(role=UserRole.institution_admin, status=InstitutionStatus.approved):
    inst_id = uuid.uuid4()
    user = User(
        id=uuid.uuid4(),
        email="admin@test.ac.rw",
        role=role,
        institution_id=inst_id,
        is_active=True,
        password_changed_at=datetime.now(timezone.utc),
    )
    user.institution = Institution(
        id=inst_id,
        name="Test University",
        code="TEST",
        official_email="info@test.ac.rw",
        status=status,
        terms_agreed_at=datetime.now(timezone.utc),
    )
    return user


@patch("app.services.admin_service.write_audit_log")
def test_archive_institution_lifecycle(mock_audit):
    db = MagicMock()
    actor = _mock_super_admin()
    inst_id = uuid.uuid4()

    inst = Institution(
        id=inst_id,
        name="Legacy Polytechnic",
        code="LPOLY",
        official_email="admin@lpoly.ac.rw",
        status=InstitutionStatus.approved,
    )

    db.query().filter().first.return_value = inst

    archived = archive_institution(db, inst_id, actor, reason="Merged into National University")
    assert archived.status == InstitutionStatus.archived
    db.commit.assert_called_once()
    mock_audit.assert_called_once()


def test_archive_institution_already_archived_fails():
    db = MagicMock()
    actor = _mock_super_admin()
    inst_id = uuid.uuid4()

    inst = Institution(
        id=inst_id,
        name="Legacy Polytechnic",
        code="LPOLY",
        official_email="admin@lpoly.ac.rw",
        status=InstitutionStatus.archived,
    )

    db.query().filter().first.return_value = inst

    with pytest.raises(HTTPException) as exc_info:
        archive_institution(db, inst_id, actor, reason="Try again")
    assert exc_info.value.status_code == 400
    assert "already archived" in exc_info.value.detail


def test_list_archived_institutions():
    db = MagicMock()
    inst1 = Institution(
        id=uuid.uuid4(),
        name="Archived Inst 1",
        code="ARC1",
        official_email="arc1@test.rw",
        status=InstitutionStatus.archived,
    )
    db.query().filter().all.return_value = [inst1]

    results = list_archived_institutions(db)
    assert len(results) == 1
    assert results[0].status == InstitutionStatus.archived


def test_require_active_institution_user_blocks_archived():
    user = _mock_staff_user(status=InstitutionStatus.archived)
    db = MagicMock()
    with pytest.raises(HTTPException) as exc_info:
        deps_module.require_active_institution_user(user=user, db=db)
    assert exc_info.value.status_code == 403
    assert "archived" in exc_info.value.detail.lower()


@patch("app.services.document_service.write_audit_log")
def test_reissue_document_record_revokes_original_and_creates_new(mock_audit):
    db = MagicMock()
    user = _mock_staff_user(role=UserRole.institution_admin)
    inst_id = user.institution_id

    orig_doc = Document(
        id=uuid.uuid4(),
        public_document_id="TEST-DEG-2026-0001",
        institution_id=inst_id,
        holder_name="Jean Baptiste",
        holder_email="holder@example.com",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class="Distinction",
        status=DocumentStatus.active,
        evidence_type="full_transcript",
        document_metadata={},
        qr_code_path="qr/test.png",
        created_by=user.id,
    )

    # First query finds original doc, second query for duplicate check returns None
    db.query().filter().first.side_effect = [orig_doc, None]

    reissued = reissue_document_record(
        db=db,
        actor=user,
        original_public_document_id="TEST-DEG-2026-0001",
        reason="Typo in department name; corrected to Software Engineering",
        department="Software Engineering",
        commit=True,
    )

    # Original document is revoked with reason
    assert orig_doc.status == DocumentStatus.revoked
    assert "Superseded by correction/reissue" in orig_doc.revoke_reason

    # New document has corrected department and reissue provenance metadata
    assert reissued.department == "Software Engineering"
    assert reissued.holder_name == "Jean Baptiste"
    assert reissued.document_metadata.get("reissue_of") == "TEST-DEG-2026-0001"
    assert "Typo" in reissued.document_metadata.get("reissue_reason")
    db.commit.assert_called()


@patch("app.services.admin_service.write_audit_log")
def test_admin_archive_institution_endpoint(mock_audit, client):
    admin = _mock_super_admin()
    inst_id = uuid.uuid4()

    inst = Institution(
        id=inst_id,
        name="Target Institute",
        code="TGT",
        official_email="tgt@test.rw",
        status=InstitutionStatus.approved,
    )

    mock_db = MagicMock()
    mock_db.query().filter().first.return_value = inst

    def mock_get_db():
        yield mock_db

    app.dependency_overrides[deps_module.get_db] = mock_get_db
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin

    try:
        response = client.post(
            f"/api/v1/admin/institutions/{inst_id}/archive",
            json={"reason": "Regulatory closure"},
        )
        assert response.status_code == 200
        assert response.json()["data"]["status"] == "archived"
    finally:
        app.dependency_overrides.clear()


@patch("app.services.document_service.write_audit_log")
def test_documents_reissue_endpoint(mock_audit, client):
    user = _mock_staff_user(role=UserRole.institution_admin)
    inst_id = user.institution_id

    orig_doc = Document(
        id=uuid.uuid4(),
        public_document_id="TEST-DEG-2026-REISSUE-ORIG",
        institution_id=inst_id,
        holder_name="Jean Pierre",
        holder_email="holder@example.com",
        document_type="DEG",
        department="Information Technology",
        issue_year=2026,
        status=DocumentStatus.active,
        evidence_type="full_transcript",
        document_metadata={},
        qr_code_path="qr/test.png",
        created_by=user.id,
    )

    mock_db = MagicMock()
    mock_db.query().filter().first.side_effect = [orig_doc, None]

    def mock_get_db():
        yield mock_db

    app.dependency_overrides[deps_module.get_db] = mock_get_db
    app.dependency_overrides[deps_module.get_current_user] = lambda: user

    try:
        response = client.post(
            "/api/v1/documents/TEST-DEG-2026-REISSUE-ORIG/reissue",
            data={
                "reason": "Name spelling update",
                "holder_name": "Jean-Pierre Ndayisaba",
            },
        )
        assert response.status_code == 200
        body = response.json()
        assert body["data"]["superseded_document_id"] == "TEST-DEG-2026-REISSUE-ORIG"
        assert body["data"]["holder_name"] == "Jean-Pierre Ndayisaba"
    finally:
        app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def _isolate_billing_for_document_unit_tests(monkeypatch):
    """These DB stubs model documents only; persisted billing is tested separately."""
    monkeypatch.setattr("app.services.billing_service.assert_can_issue_document", lambda *args: None)
