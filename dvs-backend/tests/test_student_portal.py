import hashlib
import pytest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4
from datetime import datetime

from fastapi.testclient import TestClient

from app.main import app
from app.api import deps as deps_module
from app.models.enums import DocumentStatus, InstitutionStatus
from app.services.otp_service import store_otp_code


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _make_institution(status=InstitutionStatus.approved):
    return SimpleNamespace(
        id=uuid4(),
        code="AUCA",
        name="Test University",
        official_email="auca@test.com",
        status=status,
    )


def _make_student(email="student@auca.ac.rw"):
    inst = _make_institution()
    return SimpleNamespace(
        id=uuid4(),
        institution_id=inst.id,
        institution=inst,
        student_number="22001234",
        full_name="Jean Pierre Habimana",
        email=email,
        program="BSc Computer Science",
        department="School of Computing",
        level="Undergraduate",
        enrollment_year=2022,
        graduation_year=2026,
        academic_records=[],
    )


def _make_document(student=None, email="student@auca.ac.rw"):
    inst = _make_institution()
    return SimpleNamespace(
        id=uuid4(),
        institution_id=inst.id,
        public_document_id="AUCA-DEG-2026-111111",
        holder_name="Jean Pierre Habimana",
        holder_email=email,
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class="First Class Honors",
        status=DocumentStatus.active,
        stamped_pdf_key="AUCA_DEG_2026_111111_stamped.pdf",
        stamped_pdf_hash=hashlib.sha256(b"dummy pdf content").hexdigest(),
        expires_at=None,
        institution=inst,
        student=student,
        created_at=datetime(2026, 1, 1),
        last_modified_at=None,
        evidence_type="full_transcript",
    )


def test_otp_request_registered_email(client):
    email = "student@auca.ac.rw"
    student = _make_student(email)

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.first.side_effect = [student, None] # Student table matches, Document table doesn't
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_db] = mock_db

    with patch("app.api.v1.endpoints.student_portal.dispatch_email_async") as mock_send:
        response = client.post("/api/v1/student-portal/otp/request", json={"email": email})
        assert response.status_code == 200
        assert response.json()["success"] is True
        assert response.json()["data"]["otp_requested"] is True
        mock_send.assert_called_once()
        assert mock_send.call_args.args[1] == email
        db.add.assert_not_called()  # the code is never written to the database


def test_otp_request_unregistered_email_returns_consistent_success(client):
    email = "unknown@auca.ac.rw"

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = None  # matches nothing
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_db] = mock_db

    with patch("app.api.v1.endpoints.student_portal.store_otp_code") as mock_store:
        response = client.post("/api/v1/student-portal/otp/request", json={"email": email})
        assert response.status_code == 200
        assert response.json()["success"] is True
        assert response.json()["data"]["otp_requested"] is True
        assert "If this email is registered" in response.json()["data"]["message"]
        mock_store.assert_not_called()
        db.add.assert_not_called()


def test_verify_otp_success_sets_cookie(client):
    email = "student@auca.ac.rw"
    student = _make_student(email)
    store_otp_code(f"student_portal:{email}", "123456")

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.all.return_value = [student]
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_db] = mock_db

    response = client.post(
        "/api/v1/student-portal/otp/verify",
        json={"email": email, "code": "123456"},
    )
    assert response.status_code == 200
    assert "student_access_token" in response.cookies
    assert response.json()["data"]["email"] == email


def test_verify_otp_wrong_code_returns_400(client):
    email = "student@auca.ac.rw"
    store_otp_code(f"student_portal:{email}", "123456")

    response = client.post(
        "/api/v1/student-portal/otp/verify",
        json={"email": email, "code": "000000"},
    )
    assert response.status_code == 400


def test_get_student_documents(client):
    email = "student@auca.ac.rw"
    student = _make_student(email)
    doc = _make_document(student=student, email=email)

    db = MagicMock()
    q = MagicMock()
    q.outerjoin.return_value = q
    q.filter.return_value = q
    q.order_by.return_value = q
    # Q33 pagination: mock count(), offset().limit().all()
    q.count.return_value = 1
    q_paginated = MagicMock()
    q_paginated.limit.return_value.all.return_value = [doc]
    q.offset.return_value = q_paginated
    db.query.return_value = q

    app.dependency_overrides[deps_module.get_current_student_email] = lambda: email
    app.dependency_overrides[deps_module.get_db] = lambda: db

    response = client.get("/api/v1/student-portal/documents")
    assert response.status_code == 200
    data = response.json()["data"]
    items = data["documents"]
    assert len(items) == 1
    assert items[0]["public_document_id"] == doc.public_document_id
    assert data["pagination"]["total"] == 1
    assert data["pagination"]["has_more"] is False


def test_get_student_pdf_success(client):
    email = "student@auca.ac.rw"
    student = _make_student(email)
    doc = _make_document(student=student, email=email)
    doc.stamped_pdf_key = "test_pdf.pdf"
    doc.stamped_file_sha256 = hashlib.sha256(b"dummy pdf content").hexdigest()

    db = MagicMock()
    q = MagicMock()
    q.options.return_value = q
    q.filter.return_value = q
    q.first.return_value = doc
    db.query.return_value = q

    app.dependency_overrides[deps_module.get_current_student_email] = lambda: email
    app.dependency_overrides[deps_module.get_db] = lambda: db

    with patch("app.services.storage.storage") as mock_storage:
        mock_storage.return_value.read.return_value = b"dummy pdf content"
        response = client.get(f"/api/v1/student-portal/documents/{doc.public_document_id}/pdf")

    assert response.status_code == 200
    assert response.content == b"dummy pdf content"


def test_get_student_pdf_access_denied(client):
    email = "student@auca.ac.rw"
    doc = _make_document(email="other@auca.ac.rw")  # owned by other student

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db.query.return_value = q

    app.dependency_overrides[deps_module.get_current_student_email] = lambda: email
    app.dependency_overrides[deps_module.get_db] = lambda: db

    response = client.get(f"/api/v1/student-portal/documents/{doc.public_document_id}/pdf")
    assert response.status_code == 403


def test_dispute_revoked_document(client):
    email = "student@auca.ac.rw"
    student = _make_student(email)
    doc = _make_document(student=student, email=email)
    doc.status = DocumentStatus.revoked

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db.query.return_value = q

    app.dependency_overrides[deps_module.get_current_student_email] = lambda: email
    app.dependency_overrides[deps_module.get_db] = lambda: db

    with (
        patch("app.services.document_service.write_audit_log"),
        patch("app.services.document_service.queue_email_after_commit") as mock_notify,
    ):
        response = client.post(f"/api/v1/student-portal/documents/{doc.public_document_id}/dispute")

    assert response.status_code == 200
    assert response.json()["data"]["status"] == "disputed"
    assert doc.status == DocumentStatus.disputed
    mock_notify.assert_called_once()
    assert mock_notify.call_args.kwargs["kind"] == "document_disputed"
