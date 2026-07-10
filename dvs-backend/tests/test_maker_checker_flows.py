"""
Tests for maker-checker workflow, document service, and bulk CSV registration.

What is tested here:
  UNIT — document_service layer:
    - Registrar creates document → status is pending_approval, no signature
    - Admin creates document directly → status is active, signature is set
    - Admin can approve a pending document → status becomes active, signature set
    - Registrar cannot approve → 403
    - Revoke requires a reason → 400 if empty
    - Revoke succeeds → status revoked
    - Dispute requires revoked status → 400 if active
    - Dispute succeeds → status disputed
    - Duplicate document (same holder/type/dept/year) → 409
    - No institution → 403

  UNIT — text sanitizer:
    - HTML tags are stripped from inputs

  INTEGRATION — bulk CSV endpoint (via TestClient, no real DB):
    - Empty CSV → error reported
    - Missing required columns → error reported
    - Invalid document type → row fails, others proceed
    - Future issue year → row fails
    - Duplicate row in same CSV → second row fails
    - Valid CSV with mixed rows → correct registered/failed counts
    - Missing holder_name → row fails
"""

import pytest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch, call
from uuid import uuid4

from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.main import app
from app.api import deps as deps_module
from app.api.v1.endpoints import documents as document_endpoints
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.services.document_service import (
    create_document_record,
    approve_document_record,
    revoke_document_record,
    dispute_document_record,
)
from app.services.text_sanitizer import normalize_for_matching, sanitize_text


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _make_institution(status=InstitutionStatus.approved):
    return SimpleNamespace(
        id=uuid4(),
        code="AUCA",
        status=status,
        name="Test University",
        official_email="admin@test.ac.rw",
        signing_private_key_pem=None,
        signing_public_key_pem=None,
    )


def _make_actor(role=UserRole.registrar, institution=None):
    inst = institution or _make_institution()
    return SimpleNamespace(
        id=uuid4(),
        role=role,
        institution_id=inst.id,
        institution=inst,
    )


def _make_db_no_duplicates():
    """DB mock where all duplicate checks return None (no conflict)."""
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = None
    q.filter_by.return_value = q
    db = MagicMock()
    db.query.return_value = q
    return db


def _make_pending_doc(institution_id):
    return SimpleNamespace(
        id=uuid4(),
        public_document_id="AUCA-DEG-2026-ABC123DEF456",
        institution_id=institution_id,
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class="First Class",
        status=DocumentStatus.pending_approval,
        file_object_key=None,
        file_sha256=None,
        document_metadata={},
        evidence_type="full_transcript",
        last_modified_at=None,
        last_modified_by=None,
        qr_code_path="pending",
        signature=None,
        stamped_pdf_key=None,
        holder_email=None,
        student=None,
        institution=_make_institution(),
    )


# ─── Unit: text sanitizer ─────────────────────────────────────────────────────

def test_sanitize_strips_html_tags():
    assert sanitize_text("<script>alert('x')</script>Hello") == "Hello"


def test_sanitize_strips_bold_tag():
    assert sanitize_text("<b>Name</b>") == "Name"


def test_sanitize_leaves_plain_text_unchanged():
    assert sanitize_text("Jean Pierre Habimana") == "Jean Pierre Habimana"


def test_sanitize_strips_nested_tags():
    assert sanitize_text("<div><p>Computer Science</p></div>") == "Computer Science"


def test_normalize_for_matching_collapses_whitespace_and_case():
    assert normalize_for_matching("  <b>  Jean   Pierre   Habimana </b>  ") == "jean pierre habimana"


# ─── Unit: create_document_record ────────────────────────────────────────────

def test_registrar_document_gets_pending_approval_status():
    db = _make_db_no_duplicates()
    actor = _make_actor(role=UserRole.registrar)

    with (
        patch("app.services.document_service.validate_metadata", return_value={}),
        patch("app.services.document_service.metadata_canonical_hash", return_value="hash"),
        patch("app.services.document_service.generate_qr_bytes", return_value=b"qr"),
        patch("app.services.document_service.write_audit_log"),
        patch("app.services.document_service.storage"),
    ):
        doc = create_document_record(
            db=db, actor=actor,
            holder_name="Jean Pierre", document_type="DEG",
            department="Computer Science", issue_year=2026,
            grade_class="First Class", source_file=None,
        )

    assert doc.status == DocumentStatus.pending_approval
    assert doc.signature is None
    assert doc.qr_code_path == "pending"


def test_admin_document_gets_active_status_and_signature():
    db = _make_db_no_duplicates()
    actor = _make_actor(role=UserRole.institution_admin)

    with (
        patch("app.services.document_service.validate_metadata", return_value={}),
        patch("app.services.document_service.metadata_canonical_hash", return_value="hash"),
        patch("app.services.document_service.generate_qr_bytes", return_value=b"qr"),
        patch("app.services.document_service.sign_document_for_institution", return_value="sig_base64"),
        patch("app.services.document_service.write_audit_log"),
        patch("app.services.document_service.storage"),
    ):
        doc = create_document_record(
            db=db, actor=actor,
            holder_name="Marie Claire", document_type="DEG",
            department="Data Science", issue_year=2026,
            grade_class=None, source_file=None,
        )

    assert doc.status == DocumentStatus.active
    assert doc.signature == "sig_base64"


def test_create_document_raises_403_when_no_institution():
    db = _make_db_no_duplicates()
    actor = SimpleNamespace(
        id=uuid4(), role=UserRole.registrar,
        institution_id=None, institution=None,
    )

    with pytest.raises(HTTPException) as exc:
        create_document_record(
            db=db, actor=actor,
            holder_name="Jean", document_type="DEG",
            department="CS", issue_year=2026,
            grade_class=None, source_file=None,
        )
    assert exc.value.status_code == 403


def test_create_document_raises_403_when_institution_not_approved():
    db = _make_db_no_duplicates()
    actor = _make_actor(
        role=UserRole.registrar,
        institution=_make_institution(status=InstitutionStatus.suspended),
    )

    with pytest.raises(HTTPException) as exc:
        create_document_record(
            db=db, actor=actor,
            holder_name="Jean", document_type="DEG",
            department="CS", issue_year=2026,
            grade_class=None, source_file=None,
        )
    assert exc.value.status_code == 403


def test_create_document_raises_409_on_duplicate():
    actor = _make_actor(role=UserRole.registrar)
    # First query (duplicate check) returns an existing doc
    existing = SimpleNamespace(public_document_id="AUCA-DEG-2026-EXISTING")
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = existing
    db = MagicMock()
    db.query.return_value = q

    with (
        patch("app.services.document_service.validate_metadata", return_value={}),
        patch("app.services.document_service.metadata_canonical_hash", return_value="hash"),
    ):
        with pytest.raises(HTTPException) as exc:
            create_document_record(
                db=db, actor=actor,
                holder_name="Jean Pierre", document_type="DEG",
                department="Computer Science", issue_year=2026,
                grade_class=None, source_file=None,
            )
    assert exc.value.status_code == 409
    assert "AUCA-DEG-2026-EXISTING" in exc.value.detail


def test_html_injection_in_holder_name_is_stripped():
    db = _make_db_no_duplicates()
    actor = _make_actor(role=UserRole.registrar)

    with (
        patch("app.services.document_service.validate_metadata", return_value={}),
        patch("app.services.document_service.metadata_canonical_hash", return_value="hash"),
        patch("app.services.document_service.generate_qr_bytes", return_value=b"qr"),
        patch("app.services.document_service.write_audit_log"),
        patch("app.services.document_service.storage"),
    ):
        doc = create_document_record(
            db=db, actor=actor,
            holder_name="<b>Jean Pierre</b>", document_type="DEG",
            department="<span>CS</span>", issue_year=2026,
            grade_class="<script>alert(1)</script>", source_file=None,
        )

    assert "<" not in doc.holder_name
    assert "<" not in doc.department
    assert doc.holder_name == "Jean Pierre"
    assert doc.department == "CS"
    assert doc.grade_class == ""


# ─── Unit: approve_document_record ───────────────────────────────────────────

def test_approve_document_sets_active_and_signature():
    actor = _make_actor(role=UserRole.institution_admin)
    pending = _make_pending_doc(actor.institution_id)
    actor.institution = pending.institution

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = pending
    db = MagicMock()
    db.query.return_value = q

    with (
        patch("app.services.document_service.metadata_canonical_hash", return_value="hash"),
        patch("app.services.document_service.generate_qr_bytes", return_value=b"qr"),
        patch("app.services.document_service.sign_document_for_institution", return_value="approved_sig"),
        patch("app.services.document_service.write_audit_log"),
        patch("app.services.document_service.storage"),
    ):
        doc = approve_document_record(db, actor, pending.public_document_id)

    assert doc.status == DocumentStatus.active
    assert doc.signature == "approved_sig"
    assert doc.last_modified_by == actor.id


def test_approve_document_raises_403_for_registrar():
    actor = _make_actor(role=UserRole.registrar)
    db = MagicMock()

    with pytest.raises(HTTPException) as exc:
        approve_document_record(db, actor, "AUCA-DEG-2026-ABC")
    assert exc.value.status_code == 403


def test_approve_document_raises_404_when_not_found():
    actor = _make_actor(role=UserRole.institution_admin)
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = None
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        approve_document_record(db, actor, "MISSING-ID")
    assert exc.value.status_code == 404


def test_approve_document_raises_400_if_already_active():
    actor = _make_actor(role=UserRole.institution_admin)
    pending = _make_pending_doc(actor.institution_id)
    pending.status = DocumentStatus.active  # already active

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = pending
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        approve_document_record(db, actor, pending.public_document_id)
    assert exc.value.status_code == 400


# ─── Unit: revoke_document_record ────────────────────────────────────────────

def test_revoke_document_succeeds():
    actor = _make_actor(role=UserRole.institution_admin)
    doc = _make_pending_doc(actor.institution_id)
    doc.status = DocumentStatus.active
    doc.holder_email = None
    doc.student = None

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with patch("app.services.document_service.write_audit_log"):
        result = revoke_document_record(db, actor, doc.public_document_id, "Fraud detected")

    assert result.status == DocumentStatus.revoked
    assert result.revoke_reason == "Fraud detected"


def test_revoke_raises_400_when_reason_empty():
    actor = _make_actor(role=UserRole.institution_admin)
    doc = _make_pending_doc(actor.institution_id)
    doc.status = DocumentStatus.active

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        revoke_document_record(db, actor, doc.public_document_id, "")
    assert exc.value.status_code == 400


def test_revoke_raises_403_for_different_institution():
    actor = _make_actor(role=UserRole.institution_admin)
    doc = _make_pending_doc(uuid4())  # different institution_id
    doc.status = DocumentStatus.active

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        revoke_document_record(db, actor, doc.public_document_id, "reason")
    assert exc.value.status_code == 403


def test_revoke_raises_400_if_already_revoked():
    actor = _make_actor(role=UserRole.institution_admin)
    doc = _make_pending_doc(actor.institution_id)
    doc.status = DocumentStatus.revoked

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        revoke_document_record(db, actor, doc.public_document_id, "reason")
    assert exc.value.status_code == 400


def test_revoke_sends_holder_email_when_holder_email_set():
    actor = _make_actor(role=UserRole.institution_admin)
    doc = _make_pending_doc(actor.institution_id)
    doc.status = DocumentStatus.active
    doc.holder_email = "holder@example.com"

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with (
        patch("app.services.document_service.write_audit_log"),
        patch("app.services.document_service.send_document_revoked_holder_notice") as mock_email,
        patch("threading.Thread") as mock_thread,
    ):
        mock_thread.return_value.start = MagicMock()
        revoke_document_record(db, actor, doc.public_document_id, "Test reason")

    mock_thread.assert_called_once()


# ─── Unit: dispute_document_record ───────────────────────────────────────────

def test_dispute_document_succeeds_on_revoked():
    doc = _make_pending_doc(uuid4())
    doc.status = DocumentStatus.revoked
    doc.institution = _make_institution()

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with (
        patch("app.services.document_service.write_audit_log"),
        patch("threading.Thread") as mock_thread,
    ):
        mock_thread.return_value.start = MagicMock()
        result = dispute_document_record(db, doc.public_document_id)

    assert result.status == DocumentStatus.disputed


def test_dispute_raises_400_if_not_revoked():
    doc = _make_pending_doc(uuid4())
    doc.status = DocumentStatus.active  # cannot dispute active

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        dispute_document_record(db, doc.public_document_id)
    assert exc.value.status_code == 400


def test_dispute_raises_404_when_doc_not_found():
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = None
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        dispute_document_record(db, "MISSING-ID")
    assert exc.value.status_code == 404


# ─── Integration: bulk CSV endpoint ──────────────────────────────────────────

@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _admin_actor():
    inst = _make_institution()
    return SimpleNamespace(
        id=uuid4(),
        role=UserRole.institution_admin,
        institution_id=inst.id,
        institution=inst,
    )


def _mock_db():
    db = MagicMock()
    db.begin_nested.return_value = MagicMock()
    db.rollback = MagicMock()
    db.commit = MagicMock()
    return db


def test_bulk_empty_csv_returns_error(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([_mock_db()])

    response = client.post(
        "/api/v1/documents/bulk",
        files={"csv_file": ("empty.csv", b"", "text/csv")},
        data={"terms_agreed": "true"},
    )
    body = response.json()
    assert body["success"] is True
    assert body["data"]["failed"][0]["error"] == "CSV file is empty or has no headers"


def test_bulk_missing_required_columns_returns_error(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([_mock_db()])

    csv = b"holder_name,document_type\nJean,DEG\n"
    response = client.post(
        "/api/v1/documents/bulk",
        files={"csv_file": ("bad.csv", csv, "text/csv")},
        data={"terms_agreed": "true"},
    )
    body = response.json()
    assert body["success"] is True
    assert "Missing required columns" in body["data"]["failed"][0]["error"]


def test_bulk_invalid_document_type_fails_that_row(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    db = _mock_db()
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([db])

    csv = (
        b"holder_name,document_type,department,issue_year\n"
        b"Jean Pierre,INVALID,Computer Science,2026\n"
    )
    response = client.post(
        "/api/v1/documents/bulk",
        files={"csv_file": ("test.csv", csv, "text/csv")},
        data={"terms_agreed": "true"},
    )
    body = response.json()
    assert body["data"]["failed_count"] == 1
    assert "document_type must be one of" in body["data"]["failed"][0]["error"]
    assert body["data"]["registered_count"] == 0


def test_bulk_future_issue_year_fails_that_row(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([_mock_db()])

    csv = (
        b"holder_name,document_type,department,issue_year\n"
        b"Jean Pierre,DEG,Computer Science,2099\n"
    )
    response = client.post(
        "/api/v1/documents/bulk",
        files={"csv_file": ("test.csv", csv, "text/csv")},
        data={"terms_agreed": "true"},
    )
    body = response.json()
    assert body["data"]["failed_count"] == 1
    assert "future" in body["data"]["failed"][0]["error"].lower()


def test_bulk_missing_holder_name_fails_that_row(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([_mock_db()])

    csv = (
        b"holder_name,document_type,department,issue_year\n"
        b",DEG,Computer Science,2026\n"
    )
    response = client.post(
        "/api/v1/documents/bulk",
        files={"csv_file": ("test.csv", csv, "text/csv")},
        data={"terms_agreed": "true"},
    )
    body = response.json()
    assert body["data"]["failed_count"] == 1
    assert "holder_name" in body["data"]["failed"][0]["error"]


def test_bulk_duplicate_row_in_csv_fails_second(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    db = _mock_db()
    def _db_gen():
        yield db
    app.dependency_overrides[document_endpoints.get_db] = _db_gen

    registered_doc = SimpleNamespace(
        public_document_id="AUCA-DEG-2026-UNIQUE001",
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class=None,
        status=SimpleNamespace(value="pending_approval"),
        qr_code_path="pending",
        stamped_pdf_key=None,
    )

    with patch("app.api.v1.endpoints.documents.create_document_record", return_value=registered_doc):
        csv = (
            b"holder_name,document_type,department,issue_year\n"
            b"Jean Pierre,DEG,Computer Science,2026\n"
            b"Jean Pierre,DEG,Computer Science,2026\n"  # exact duplicate
        )
        response = client.post(
            "/api/v1/documents/bulk",
            files={"csv_file": ("test.csv", csv, "text/csv")},
            data={"terms_agreed": "true"},
        )

    body = response.json()
    assert body["data"]["registered_count"] == 1
    assert body["data"]["failed_count"] == 1
    assert "Duplicate" in body["data"]["failed"][0]["error"]


def test_bulk_mixed_valid_and_invalid_rows(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    db = _mock_db()
    def _db_gen():
        yield db
    app.dependency_overrides[document_endpoints.get_db] = _db_gen

    call_count = {"n": 0}

    def mock_create(**kwargs):
        call_count["n"] += 1
        if call_count["n"] == 1:
            return SimpleNamespace(
                public_document_id="AUCA-DEG-2026-ROW001",
                holder_name=kwargs["holder_name"],
                document_type=kwargs["document_type"],
                department=kwargs["department"],
                issue_year=kwargs["issue_year"],
                grade_class=kwargs["grade_class"],
                status=SimpleNamespace(value="pending_approval"),
                qr_code_path="pending",
                stamped_pdf_key=None,
            )
        raise HTTPException(status_code=409, detail="A document already exists. Document ID: AUCA-DEG-2026-EXISTING")

    with patch("app.api.v1.endpoints.documents.create_document_record", side_effect=mock_create):
        csv = (
            b"holder_name,document_type,department,issue_year\n"
            b"Jean Pierre,DEG,Computer Science,2026\n"
            b"Marie Claire,DEG,Data Science,2026\n"
        )
        response = client.post(
            "/api/v1/documents/bulk",
            files={"csv_file": ("test.csv", csv, "text/csv")},
            data={"terms_agreed": "true"},
        )

    body = response.json()
    assert body["data"]["total"] == 2
    assert body["data"]["registered_count"] == 1
    assert body["data"]["failed_count"] == 1
    assert body["data"]["registered"][0]["public_document_id"] == "AUCA-DEG-2026-ROW001"
    assert "Already registered" in body["data"]["failed"][0]["error"]


def test_bulk_custom_id_without_terms_fails(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([_mock_db()])

    csv = (
        b"holder_name,document_type,department,issue_year,grade_class,evidence_type,custom_id\n"
        b"Jean Pierre,DEG,Computer Science,2026,,full_transcript,CUSTOM-001\n"
    )
    response = client.post(
        "/api/v1/documents/bulk",
        files={"csv_file": ("test.csv", csv, "text/csv")},
        data={"terms_agreed": "false"},  # terms NOT agreed
    )
    body = response.json()
    assert body["data"]["failed_count"] == 1
    assert "custom ID terms" in body["data"]["failed"][0]["error"]


def test_bulk_invalid_email_fails_that_row(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([_mock_db()])

    csv = (
        b"holder_name,document_type,department,issue_year,holder_email\n"
        b"Jean Pierre,DEG,Computer Science,2026,not-an-email\n"
    )
    response = client.post(
        "/api/v1/documents/bulk",
        files={"csv_file": ("test.csv", csv, "text/csv")},
        data={"terms_agreed": "true"},
    )
    body = response.json()
    assert body["data"]["failed_count"] == 1
    assert "email" in body["data"]["failed"][0]["error"].lower()


def test_bulk_csv_template_endpoint_returns_csv(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    response = client.get("/api/v1/documents/bulk/template")
    assert response.status_code == 200
    assert "text/csv" in response.headers["content-type"]
    assert b"holder_name" in response.content
    assert b"document_type" in response.content


def test_bulk_student_number_link_success(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    mock_student = SimpleNamespace(id=uuid4(), student_number="22001234")
    q = MagicMock()
    q.filter.return_value = q
    q.first.side_effect = [mock_student]  # Found the student

    db = _mock_db()
    db.query.return_value = q
    def _db_gen():
        yield db
    app.dependency_overrides[document_endpoints.get_db] = _db_gen

    registered_doc = SimpleNamespace(
        public_document_id="AUCA-DEG-2026-ROW001",
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class=None,
        status=SimpleNamespace(value="active"),
        qr_code_path="stamped",
        stamped_pdf_key=None,
    )

    csv = (
        b"holder_name,document_type,department,issue_year,student_number\n"
        b"Jean Pierre,DEG,Computer Science,2026,22001234\n"
    )
    with (
        patch("app.api.v1.endpoints.documents.create_document_record", return_value=registered_doc) as mock_create,
    ):
        response = client.post(
            "/api/v1/documents/bulk",
            files={"csv_file": ("test.csv", csv, "text/csv")},
            data={"terms_agreed": "true"},
        )

    body = response.json()
    assert body["data"]["registered_count"] == 1
    assert body["data"]["failed_count"] == 0
    mock_create.assert_called_once()
    assert mock_create.call_args[1]["student_id"] == mock_student.id


def test_bulk_student_number_not_found_auto_creates_student(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    q = MagicMock()
    q.filter.return_value = q
    q.first.side_effect = [None]  # Student not found

    db = _mock_db()
    db.query.return_value = q
    def _db_gen():
        yield db
    app.dependency_overrides[document_endpoints.get_db] = _db_gen

    registered_doc = SimpleNamespace(
        public_document_id="AUCA-DEG-2026-ROW001",
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class=None,
        status=SimpleNamespace(value="active"),
        qr_code_path="stamped",
        stamped_pdf_key=None,
    )

    csv = (
        b"holder_name,document_type,department,issue_year,student_number\n"
        b"Jean Pierre,DEG,Computer Science,2026,22001234\n"
    )
    with (
        patch("app.api.v1.endpoints.documents.create_document_record", return_value=registered_doc) as mock_create,
    ):
        response = client.post(
            "/api/v1/documents/bulk",
            files={"csv_file": ("test.csv", csv, "text/csv")},
            data={"terms_agreed": "true"},
        )

    body = response.json()
    assert body["data"]["registered_count"] == 1
    assert body["data"]["failed_count"] == 0
    assert db.add.called

