import uuid
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.student import Student
from app.models.user import User


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def _create_user(role: UserRole, inst_id: uuid.UUID | None = None, is_active: bool = True):
    user = User(
        id=uuid.uuid4(),
        email=f"{role.value}_{uuid.uuid4().hex[:6]}@dvs.rw",
        role=role,
        institution_id=inst_id,
        is_active=is_active,
        password_changed_at=datetime.now(timezone.utc),
    )
    if inst_id:
        user.institution = Institution(
            id=inst_id,
            name=f"Inst-{inst_id.hex[:6]}",
            code=f"INS{inst_id.hex[:4].upper()}",
            official_email=f"inst_{inst_id.hex[:6]}@dvs.rw",
            status=InstitutionStatus.approved,
            terms_agreed_at=datetime.now(timezone.utc),
        )
    return user


# ── 1. Unauthenticated Access Matrix (Must return 401) ────────────────────────

@pytest.mark.parametrize(
    "method,path",
    [
        ("GET", "/api/v1/admin/audit-logs"),
        ("GET", "/api/v1/admin/stats"),
        ("GET", "/api/v1/admin/institutions/all"),
        ("GET", "/api/v1/admin/platform-users"),
        ("GET", "/api/v1/admin/institutions/analytics"),
        ("GET", "/api/v1/documents"),
        ("GET", "/api/v1/documents/stats"),
        ("GET", "/api/v1/documents/export"),
        ("POST", "/api/v1/documents"),
        ("GET", "/api/v1/institutions/users"),
        ("GET", "/api/v1/institutions/billing"),
        ("GET", "/api/v1/institutions/settings"),
        ("GET", "/api/v1/students"),
        ("POST", "/api/v1/students"),
        ("GET", "/api/v1/student-portal/me"),
        ("GET", "/api/v1/student-portal/documents"),
        ("GET", "/api/v1/student-portal/verifications"),
    ],
)
def test_unauthenticated_requests_fail_with_401(client, method, path):
    if method == "GET":
        response = client.get(path)
    elif method == "POST":
        response = client.post(path, json={})
    assert response.status_code == 401


# ── 2. RBAC / Wrong-Role Enforcement Matrix (Must return 403) ─────────────────

def test_auditor_cannot_modify_or_create_documents(client):
    inst_id = uuid.uuid4()
    auditor = _create_user(role=UserRole.auditor, inst_id=inst_id)

    app.dependency_overrides[deps_module.get_current_user] = lambda: auditor
    try:
        resp_create = client.post("/api/v1/documents", data={"holder_name": "Test", "document_type": "DEG"})
        assert resp_create.status_code == 403

        resp_approve = client.post("/api/v1/documents/DOC-001/approve")
        assert resp_approve.status_code == 403

        resp_revoke = client.post("/api/v1/documents/DOC-001/revoke", data={"reason": "Fraud"})
        assert resp_revoke.status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_registrar_cannot_access_super_admin_or_approve_documents(client):
    inst_id = uuid.uuid4()
    registrar = _create_user(role=UserRole.registrar, inst_id=inst_id)

    app.dependency_overrides[deps_module.get_current_user] = lambda: registrar
    try:
        resp_admin = client.get("/api/v1/admin/stats")
        assert resp_admin.status_code == 403

        resp_users = client.get("/api/v1/admin/platform-users")
        assert resp_users.status_code == 403

        resp_approve = client.post("/api/v1/documents/DOC-001/approve")
        assert resp_approve.status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_institution_admin_cannot_access_platform_super_admin_routes(client):
    inst_id = uuid.uuid4()
    admin = _create_user(role=UserRole.institution_admin, inst_id=inst_id)

    app.dependency_overrides[deps_module.get_current_user] = lambda: admin
    try:
        resp_audit = client.get("/api/v1/admin/audit-logs")
        assert resp_audit.status_code == 403

        resp_insts = client.get("/api/v1/admin/institutions/all")
        assert resp_insts.status_code == 403

        resp_analytics = client.get("/api/v1/admin/institutions/analytics")
        assert resp_analytics.status_code == 403
    finally:
        app.dependency_overrides.clear()


# ── 3. Cross-Tenant Isolation Matrix (Tenant A vs Tenant B) ───────────────────

def test_cross_tenant_document_access_blocked(client):
    inst_a = uuid.uuid4()
    inst_b = uuid.uuid4()

    user_a = _create_user(role=UserRole.institution_admin, inst_id=inst_a)

    doc_b = Document(
        id=uuid.uuid4(),
        public_document_id="INSTB-DEG-2026-9999",
        institution_id=inst_b,
        holder_name="Student B",
        document_type="DEG",
        department="Engineering",
        issue_year=2026,
        status=DocumentStatus.active,
        evidence_type="full_transcript",
        document_metadata={},
        qr_code_path="qr/test.png",
        created_by=uuid.uuid4(),
    )

    mock_db = MagicMock()
    mock_db.query().filter().first.return_value = doc_b

    def mock_get_db():
        yield mock_db

    app.dependency_overrides[deps_module.get_db] = mock_get_db
    app.dependency_overrides[deps_module.get_current_user] = lambda: user_a

    try:
        # Tenant A admin attempts to revoke Tenant B document -> 403 Forbidden
        resp_revoke = client.post("/api/v1/documents/INSTB-DEG-2026-9999/revoke", data={"reason": "Malicious"})
        assert resp_revoke.status_code == 403

        # Tenant A admin attempts to reissue Tenant B document -> 404 (scoped lookup)
        mock_db.query().filter().first.return_value = None
        resp_reissue = client.post("/api/v1/documents/INSTB-DEG-2026-9999/reissue", data={"reason": "Correction"})
        assert resp_reissue.status_code == 404
    finally:
        app.dependency_overrides.clear()


def test_cross_tenant_student_record_access_blocked(client):
    inst_a = uuid.uuid4()
    inst_b = uuid.uuid4()

    user_a = _create_user(role=UserRole.registrar, inst_id=inst_a)

    student_b_id = uuid.uuid4()

    mock_db = MagicMock()
    # Student lookup scoped to institution_id == actor.institution_id returns None for cross-tenant
    mock_db.query().filter().first.return_value = None

    def mock_get_db():
        yield mock_db

    app.dependency_overrides[deps_module.get_db] = mock_get_db
    app.dependency_overrides[deps_module.get_current_user] = lambda: user_a

    try:
        resp_get = client.get(f"/api/v1/students/{student_b_id}")
        assert resp_get.status_code == 404

        resp_records = client.get(f"/api/v1/students/{student_b_id}/records")
        assert resp_records.status_code == 404
    finally:
        app.dependency_overrides.clear()


# ── 4. Public Endpoints Accessibility (No Token Required) ────────────────────

def test_public_endpoints_accessible_without_authentication(client):
    mock_db = MagicMock()
    mock_db.query().filter().count.return_value = 10
    mock_db.query().count.return_value = 5
    mock_db.query().filter().all.return_value = []

    def mock_get_db():
        yield mock_db

    app.dependency_overrides[deps_module.get_db] = mock_get_db
    try:
        resp_stats = client.get("/api/v1/verification/public/stats")
        assert resp_stats.status_code == 200

        resp_insts = client.get("/api/v1/verification/public/institutions")
        assert resp_insts.status_code == 200

        resp_tiers = client.get("/api/v1/institutions/pricing-tiers")
        assert resp_tiers.status_code == 200
    finally:
        app.dependency_overrides.clear()
