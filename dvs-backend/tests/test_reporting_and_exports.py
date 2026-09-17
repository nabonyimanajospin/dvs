import csv
import io
import uuid
from datetime import datetime, timezone
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.core.security import create_access_token
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import VerificationLog
from app.models.student import Student
from app.models.user import User


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def _mock_staff_user(role=UserRole.institution_admin, inst_id=None):
    inst_id = inst_id or uuid.uuid4()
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
        status=InstitutionStatus.approved,
        terms_agreed_at=datetime.now(timezone.utc),
    )
    return user


def test_export_institution_documents_csv(client):
    user = _mock_staff_user()
    inst_id = user.institution_id

    doc1 = Document(
        id=uuid.uuid4(),
        public_document_id="TEST-DEG-2026-0001",
        institution_id=inst_id,
        holder_name="=Alice Malicious", # Formula injection test
        holder_email="alice@test.ac.rw",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class="Distinction",
        status=DocumentStatus.active,
        evidence_type="full_transcript",
        created_at=datetime.now(timezone.utc),
    )

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.order_by.return_value = q
    q.limit.return_value = q
    q.all.return_value = [doc1]
    q.first.return_value = user.institution
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_db] = mock_db
    app.dependency_overrides[deps_module.get_current_user] = lambda: user

    try:
        response = client.get(
            "/api/v1/documents/export",
            headers={"Authorization": "Bearer mock-token"},
        )
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/csv")
        assert "attachment; filename=" in response.headers["content-disposition"]

        reader = list(csv.reader(io.StringIO(response.text)))
        assert len(reader) == 2 # Header + 1 row
        headers = reader[0]
        assert "public_document_id" in headers
        assert "holder_name" in headers

        row = reader[1]
        assert row[0] == "TEST-DEG-2026-0001"
        # Formula injection check: '=' should be escaped with single quote
        assert row[1] == "'=Alice Malicious"
        assert row[7] == "active"
    finally:
        app.dependency_overrides.clear()


def test_export_institution_verifications_csv(client):
    user = _mock_staff_user()

    vlog = VerificationLog(
        id=101,
        public_document_id="TEST-DEG-2026-0001",
        outcome="VERIFIED",
        requester_ip="192.168.1.100",
        checked_at=datetime.now(timezone.utc),
    )

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.order_by.return_value = q
    q.limit.return_value = q
    q.all.return_value = [vlog]
    q.first.return_value = user.institution
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_db] = mock_db
    app.dependency_overrides[deps_module.get_current_user] = lambda: user

    try:
        response = client.get(
            "/api/v1/documents/verifications/export?outcome=VERIFIED",
            headers={"Authorization": "Bearer mock-token"},
        )
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/csv")

        reader = list(csv.reader(io.StringIO(response.text)))
        assert len(reader) == 2
        assert reader[0] == ["id", "document_id", "outcome", "requester_ip", "checked_at"]
        assert reader[1][1] == "TEST-DEG-2026-0001"
        assert reader[1][2] == "VERIFIED"
    finally:
        app.dependency_overrides.clear()


def test_student_portal_get_verification_history(client):
    email = "student@auca.ac.rw"

    vlog = VerificationLog(
        id=202,
        public_document_id="AUCA-DIP-2026-0099",
        outcome="VERIFIED",
        requester_ip="10.0.0.1",
        checked_at=datetime.now(timezone.utc),
    )

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.count.return_value = 1
    q.order_by.return_value = q
    q.offset.return_value = q
    q.limit.return_value = q
    q.all.return_value = [vlog]
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_db] = mock_db
    app.dependency_overrides[deps_module.get_current_student_email] = lambda: email

    try:
        response = client.get("/api/v1/student-portal/verifications")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert data["data"]["total"] == 1
        assert len(data["data"]["items"]) == 1
        assert data["data"]["items"][0]["document_id"] == "AUCA-DIP-2026-0099"
        assert data["data"]["items"][0]["outcome"] == "VERIFIED"
    finally:
        app.dependency_overrides.clear()
