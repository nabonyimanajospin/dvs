import pytest
import hashlib
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4
from datetime import datetime, timezone
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.models.enums import UserRole, DocumentStatus, InstitutionStatus
from app.models.document import Document
from app.services.document_service import create_document_record, approve_document_record
from app.services.verification_service import verify_document_and_log
from app.main import app
from app.api import deps as deps_module
from app.api.v1.endpoints import documents as document_endpoints

# --- Service Layer Tests ---

def test_create_document_record_pending_for_registrar():
    db = MagicMock()
    # Mock duplicate check to return None
    db.query().filter().first.return_value = None
    
    actor = SimpleNamespace(
        id=uuid4(),
        role=UserRole.registrar,
        institution_id=uuid4(),
        institution=SimpleNamespace(
            id=uuid4(),
            code="AUCA",
            status=InstitutionStatus.approved,
            official_email="registrar@auca.ac.rw"
        )
    )
    
    with patch("app.services.document_service.validate_metadata", return_value={}), \
         patch("app.services.document_service.metadata_canonical_hash", return_value="hash"), \
         patch("app.services.document_service.write_audit_log"):
         
        doc = create_document_record(
            db=db,
            actor=actor,
            holder_name="Jean Pierre",
            document_type="DEG",
            department="Computer Science",
            issue_year=2026,
            grade_class="First Class Honors",
            source_file=None,
            commit=True
        )
        
        assert doc.status == DocumentStatus.pending_approval
        assert doc.verification_pin_hash is None
        assert doc.plaintext_pin is None


def test_create_document_record_active_for_admin():
    db = MagicMock()
    db.query().filter().first.return_value = None
    
    actor = SimpleNamespace(
        id=uuid4(),
        role=UserRole.institution_admin,
        institution_id=uuid4(),
        institution=SimpleNamespace(
            id=uuid4(),
            code="AUCA",
            status=InstitutionStatus.approved,
            official_email="admin@auca.ac.rw"
        )
    )
    
    with patch("app.services.document_service.validate_metadata", return_value={}), \
         patch("app.services.document_service.metadata_canonical_hash", return_value="hash"), \
         patch("app.services.document_service.sign_document_for_institution", return_value="sig"), \
         patch("app.services.document_service.write_audit_log"):
         
        doc = create_document_record(
            db=db,
            actor=actor,
            holder_name="Jean Pierre",
            document_type="DEG",
            department="Computer Science",
            issue_year=2026,
            grade_class="First Class Honors",
            source_file=None,
            commit=True
        )
        
        assert doc.status == DocumentStatus.active
        assert doc.verification_pin_hash is not None
        assert doc.plaintext_pin is not None
        assert len(doc.plaintext_pin) == 6


def test_approve_document_record_success():
    db = MagicMock()
    
    pending_doc = Document(
        public_document_id="AUCA-DEG-2026-ABC123DEF456",
        institution_id=uuid4(),
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        status=DocumentStatus.pending_approval,
        file_object_key=None,
    )
    db.query().filter().first.return_value = pending_doc
    
    actor = SimpleNamespace(
        id=uuid4(),
        role=UserRole.institution_admin,
        institution_id=pending_doc.institution_id,
        institution=SimpleNamespace(
            id=pending_doc.institution_id,
            code="AUCA",
            status=InstitutionStatus.approved,
            official_email="admin@auca.ac.rw"
        )
    )
    
    with patch("app.services.document_service.metadata_canonical_hash", return_value="hash"), \
         patch("app.services.document_service.sign_document_for_institution", return_value="sig"), \
         patch("app.services.document_service.write_audit_log"):
         
        row, pin = approve_document_record(db, actor, "AUCA-DEG-2026-ABC123DEF456")
        
        assert row.status == DocumentStatus.active
        assert row.verification_pin_hash is not None
        assert pin is not None
        assert len(pin) == 6


def test_approve_document_record_forbidden_for_registrar():
    db = MagicMock()
    actor = SimpleNamespace(
        id=uuid4(),
        role=UserRole.registrar,
        institution_id=uuid4()
    )
    
    with pytest.raises(HTTPException) as excinfo:
        approve_document_record(db, actor, "AUCA-DEG-2026-ABC123DEF456")
    
    assert excinfo.value.status_code == 403
    assert "Only institution admins can approve" in excinfo.value.detail


def test_verify_document_pin_levels():
    db = MagicMock()
    
    pin = "123456"
    pin_hash = hashlib.sha256(pin.encode()).hexdigest()
    
    active_doc = Document(
        public_document_id="AUCA-DEG-2026-ABC123DEF456",
        institution_id=uuid4(),
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        status=DocumentStatus.active,
        verification_pin_hash=pin_hash,
        student=SimpleNamespace(
            id=uuid4(),
            student_number="12345",
            program="Computer Science",
            department="Computer Science",
            level="UG",
            enrollment_year=2022,
            graduation_year=2026,
            academic_records=[]
        ),
        institution=SimpleNamespace(
            name="AUCA",
            code="AUCA",
            logo_url="logo.png",
            website="auca.ac.rw",
            holder_label="Student",
            allow_public_pdf=True,
            official_email="admin@auca.ac.rw"
        ),
        created_at=datetime.now(timezone.utc)
    )
    
    db.query().filter().first.return_value = active_doc
    
    with patch("app.services.verification_service.verify_signature_for_institution", return_value=True), \
         patch("app.services.verification_service.send_document_verification_notice"):
         
        # 1. Verify without PIN -> Should lock details
        result = verify_document_and_log(
            db=db,
            public_document_id="AUCA-DEG-2026-ABC123DEF456",
            requester_ip="127.0.0.1",
            user_agent="test",
            pin=None
        )
        assert result["status"] == "VERIFIED"
        assert result["details_locked"] is True
        assert result["student_id"] is None
        assert result["department"] is None
        
        # 2. Verify with correct PIN -> Should unlock details
        result = verify_document_and_log(
            db=db,
            public_document_id="AUCA-DEG-2026-ABC123DEF456",
            requester_ip="127.0.0.1",
            user_agent="test",
            pin="123456"
        )
        assert result["status"] == "VERIFIED"
        assert result["details_locked"] is False
        assert result["student_id"] is not None
        assert result["department"] == "Computer Science"

        # 3. Verify with incorrect PIN -> Should lock details
        result = verify_document_and_log(
            db=db,
            public_document_id="AUCA-DEG-2026-ABC123DEF456",
            requester_ip="127.0.0.1",
            user_agent="test",
            pin="wrong"
        )
        assert result["status"] == "VERIFIED"
        assert result["details_locked"] is True
        assert result["student_id"] is None


# --- Endpoint / API Layer Tests ---

@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_approve_document_endpoint_success(client, monkeypatch):
    admin_user = SimpleNamespace(
        role=UserRole.institution_admin,
        id=uuid4(),
        institution_id=uuid4()
    )
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin_user
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([None])
    
    mock_doc = SimpleNamespace(
        id=uuid4(),
        public_document_id="AUCA-DEG-2026-ABC123DEF456",
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class="First Class Honors",
        status=SimpleNamespace(value="active"),
        qr_code_path="AUCA-DEG-2026-ABC123DEF456.png",
        created_at=datetime.now(timezone.utc),
        stamped_pdf_key="stamped.pdf"
    )
    
    monkeypatch.setattr(
        document_endpoints,
        "approve_document_record",
        lambda db, actor, public_document_id: (mock_doc, "123456")
    )
    
    response = client.post(
        "/api/v1/documents/AUCA-DEG-2026-ABC123DEF456/approve",
        headers={"x-request-id": "doc-approve"}
    )
    
    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    assert body["data"]["status"] == "active"
    assert body["data"]["verification_pin"] == "123456"
    assert body["request_id"] == "doc-approve"


def test_resilient_bulk_register_endpoint(client, monkeypatch):
    admin_user = SimpleNamespace(
        role=UserRole.institution_admin,
        id=uuid4(),
        institution_id=uuid4(),
        institution=SimpleNamespace(
            id=uuid4(),
            code="AUCA",
            default_evidence_type="full_transcript"
        )
    )
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin_user
    def mock_db_gen():
        yield MagicMock()
    app.dependency_overrides[document_endpoints.get_db] = mock_db_gen
    
    # Custom mocks for create_document_record in bulk
    # Let's make the 1st row pass and 2nd row fail inside create_document_record
    row_count = 0
    def mock_create_document_record(**kwargs):
        nonlocal row_count
        row_count += 1
        if row_count == 1:
            # Succeeded row
            return SimpleNamespace(
                public_document_id="AUCA-DEG-2026-ROW1",
                holder_name=kwargs["holder_name"],
                document_type=kwargs["document_type"],
                department=kwargs["department"],
                issue_year=kwargs["issue_year"],
                grade_class=kwargs["grade_class"],
                status=SimpleNamespace(value="active"),
                plaintext_pin="111111"
            )
        else:
            # Failed row
            raise HTTPException(status_code=409, detail="This exact PDF file has already been registered.")
            
    monkeypatch.setattr(
        document_endpoints,
        "create_document_record",
        mock_create_document_record
    )
    
    # CSV content with 2 rows
    csv_content = (
        "holder_name,document_type,department,issue_year,grade_class,evidence_type,custom_id\n"
        "Jean Pierre,DEG,Computer Science,2026,First Class Honors,full_transcript,\n"
        "Marie Claire,TRN,Data Science,2026,,training_record,\n"
    )
    
    response = client.post(
        "/api/v1/documents/bulk",
        files={"csv_file": ("bulk.csv", csv_content.encode("utf-8-sig"), "text/csv")},
        data={"terms_agreed": "true"}
    )
    
    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    data = body["data"]
    assert data["total"] == 2
    assert data["registered_count"] == 1
    assert data["failed_count"] == 1
    assert data["registered"][0]["holder_name"] == "Jean Pierre"
    assert data["registered"][0]["public_document_id"] == "AUCA-DEG-2026-ROW1"
    assert data["registered"][0]["verification_pin"] == "111111"
    assert data["failed"][0]["row"] == 2
    assert "already been registered" in data["failed"][0]["error"]
