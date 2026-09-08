import pytest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.main import app
from app.api import deps as deps_module
from app.api.v1.endpoints import students as student_endpoints
from app.api.v1.endpoints import verification as verification_endpoints
from app.api.v1.endpoints import documents as document_endpoints
from app.models.enums import UserRole, InstitutionStatus, DocumentStatus


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _make_institution():
    return SimpleNamespace(
        id=uuid4(),
        code="AUCA",
        status=InstitutionStatus.approved,
        name="Test University",
        official_email="admin@test.ac.rw",
        has_students=True,
        has_courses=True,
        has_grades=True,
        allow_public_pdf=True,
        terms_agreed_at=datetime.now(timezone.utc),
    )


def _make_actor(role=UserRole.institution_admin):
    inst = _make_institution()
    return SimpleNamespace(
        id=uuid4(),
        role=role,
        institution_id=inst.id,
        institution=inst,
        password_changed_at=datetime.now(timezone.utc),
    )


def _make_document(*, status=DocumentStatus.active, holder_email=None):
    inst = _make_institution()
    return SimpleNamespace(
        id=uuid4(),
        public_document_id=f"AUCA-DEG-2026-{uuid4().hex[:12].upper()}",
        holder_name="Jean Pierre",
        holder_email=holder_email,
        document_type="DEG",
        department="Computer Science",
        issue_year=2024,
        grade_class="First Class",
        status=status,
        expires_at=None,
        revoked_at=None,
        revoke_reason=None,
        signature=None,
        file_sha256=None,
        file_object_key=None,
        stamped_pdf_key=None,
        verification_pin_hash=None,
        document_metadata={},
        evidence_type="full_transcript",
        last_modified_at=None,
        student=None,
        institution=inst,
        institution_id=inst.id,
    )


def _db_gen(db):
    def _gen():
        yield db
    return _gen


# ─── Dispute Flow OTP Tests ───────────────────────────────────────────────────

def test_request_otp_for_revoked_document_allowed(client):
    doc = _make_document(status=DocumentStatus.revoked, holder_email="holder@test.com")
    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db.query.return_value = q

    app.dependency_overrides[verification_endpoints.get_db] = _db_gen(db)

    with (
        patch("app.api.v1.endpoints.verification._otp_request_limiter.allow_request", return_value=True),
        patch("app.api.v1.endpoints.verification.generate_otp_code", return_value="123456"),
        patch("app.api.v1.endpoints.verification.store_otp_code"),
        patch("app.api.v1.endpoints.verification.send_document_otp_code")
    ):
        response = client.post(f"/api/v1/verification/{doc.public_document_id}/otp/request")

    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["otp_requested"] is True
    assert "challenge_id" in body["data"]


def test_dispute_otp_locked_without_token_returns_403(client):
    doc = _make_document(status=DocumentStatus.revoked, holder_email="holder@test.com")
    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db.query.return_value = q

    app.dependency_overrides[document_endpoints.get_db] = _db_gen(db)

    # Calling dispute without any token should return 403 Forbidden
    response = client.post(
        f"/api/v1/documents/{doc.public_document_id}/dispute",
        json={"contact_email": "holder@test.com"}
    )
    assert response.status_code == 403
    assert "verification code" in response.json()["error"]["message"].lower()


def test_dispute_otp_locked_with_valid_token_succeeds(client):
    doc = _make_document(status=DocumentStatus.revoked, holder_email="holder@test.com")
    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db.query.return_value = q

    app.dependency_overrides[document_endpoints.get_db] = _db_gen(db)

    with (
        patch("app.services.otp_service.validate_proof_access_token", return_value=True),
        patch("app.api.v1.endpoints.documents.dispute_document_record", return_value=doc)
    ):
        response = client.post(
            f"/api/v1/documents/{doc.public_document_id}/dispute",
            json={"contact_email": "holder@test.com", "token": "some-valid-token"}
        )

    assert response.status_code == 200
    assert response.json()["success"] is True


def test_dispute_wrong_contact_email_returns_403(client):
    doc = _make_document(status=DocumentStatus.revoked, holder_email="holder@test.com")
    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db.query.return_value = q

    app.dependency_overrides[document_endpoints.get_db] = _db_gen(db)

    with patch("app.services.otp_service.validate_proof_access_token", return_value=True):
        response = client.post(
            f"/api/v1/documents/{doc.public_document_id}/dispute",
            json={"contact_email": "attacker@evil.com", "token": "valid-token"},
        )

    assert response.status_code == 403
    assert "does not match" in response.json()["error"]["message"].lower()


# ─── Student Bulk Import Partial Success Test ─────────────────────────────────

def test_student_bulk_import_partial_success(client):
    actor = _make_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    db = MagicMock()
    db.begin_nested = MagicMock()
    db.commit = MagicMock()
    db.flush = MagicMock()

    # Stub the DB query filter to return no student profile initially
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = None
    db.query.return_value = q

    app.dependency_overrides[student_endpoints.get_db] = _db_gen(db)

    # CSV has 1 valid row (Jean Pierre) and 1 invalid row (Marie Claire with invalid date of birth format)
    csv_content = (
        b"student_number,full_name,program,department,level,"
        b"enrollment_year,graduation_year,email,phone,date_of_birth,"
        b"course_code,course_name,credits,grade,score,semester,academic_year\n"
        b"22001234,Jean Pierre,BSc CS,School of Computing,Undergraduate,"
        b"2022,2026,jean@example.com,+250700000001,2002-04-12,"
        b"CS301,Database Systems,3,A,85,Semester 1,2025-2026\n"
        b"22001235,Marie Claire,BSc IT,School of Computing,Undergraduate,"
        b"2022,2026,marie@example.com,,invalid-dob-format,CS301,Database Systems,3,A,90,Semester 1,2025-2026\n"
    )

    with patch("app.api.v1.endpoints.students.write_audit_log"):
        response = client.post(
            "/api/v1/students/bulk",
            files={"csv_file": ("students_mixed.csv", csv_content, "text/csv")},
        )

    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    # The valid row should be processed
    assert body["data"]["created_students"] == 1
    # The invalid row should be reported in the failed list
    assert len(body["data"]["failed"]) == 1
    assert body["data"]["failed"][0]["row"] == 2
    assert "date_of_birth" in body["data"]["failed"][0]["error"].lower()


# ─── File Hash Verification Endpoint (Phase E4) ─────────────────────────────────

def test_verify_file_hash_match_on_original_only_returns_tampered(client):
    import hashlib
    file_content = b"%PDF-Mock-Content-For-Testing-Hash"
    file_hash = hashlib.sha256(file_content).hexdigest()

    doc = _make_document(status=DocumentStatus.active)
    doc.file_sha256 = file_hash
    doc.stamped_file_sha256 = None

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.first.side_effect = [None, doc]  # stamped miss, original hit
    db.query.return_value = q

    app.dependency_overrides[verification_endpoints.get_db] = _db_gen(db)

    response = client.post(
        "/api/v1/verification/verify-file",
        files={"file": ("certificate.pdf", file_content, "application/pdf")},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["status"] == "TAMPERED"
    assert "stamped" in body["data"]["reason"].lower()


def test_verify_file_hash_mismatch_returns_not_found(client):
    file_content = b"%PDF-Some-Other-PDF-Content-No-Match"

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = None
    db.query.return_value = q

    app.dependency_overrides[verification_endpoints.get_db] = _db_gen(db)

    response = client.post(
        "/api/v1/verification/verify-file",
        files={"file": ("fake_certificate.pdf", file_content, "application/pdf")},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["status"] == "NOT_FOUND"
    assert "No matching registered document" in body["data"]["reason"]
