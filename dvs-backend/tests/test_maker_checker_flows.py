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
    - CSV template includes pdf_filename for ZIP matching
"""

import hashlib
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
        has_students=True,
        has_courses=True,
        has_grades=True,
        default_evidence_type="full_transcript",
        terms_agreed_at=datetime.now(timezone.utc),
    )


def _make_actor(role=UserRole.registrar, institution=None):
    inst = institution or _make_institution()
    return SimpleNamespace(
        id=uuid4(),
        role=role,
        institution_id=inst.id,
        institution=inst,
        password_changed_at=datetime.now(timezone.utc),
    )


def _make_db_no_duplicates():
    """DB mock where all duplicate checks return None (no conflict)."""
    q = MagicMock()
    q.filter.return_value = q
    q.with_for_update.return_value = q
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
        file_object_key="original/cert.pdf",
        file_sha256=hashlib.sha256(b"%PDF-1.4 test content").hexdigest(),
        document_metadata={},
        evidence_type="full_transcript",
        last_modified_at=None,
        last_modified_by=None,
        created_by=None,
        qr_code_path="pending",
        signature=None,
        stamped_pdf_key=None,
        holder_email=None,
        student=None,
        institution=_make_institution(),
    )


def _mock_pdf_upload():
    upload = MagicMock()
    upload.filename = "certificate.pdf"
    return upload


def _pdf_field_patches():
    """Patches for required PDF upload in create_document_record."""
    return (
        patch("app.services.document_service.read_upload_bytes", return_value=b"%PDF-1.4 test content"),
        patch("app.services.document_service.validate_pdf_content"),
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
        patch("app.services.document_service.read_upload_bytes", return_value=b"%PDF-1.4 test content"),
        patch("app.services.document_service.validate_pdf_content"),
    ):
        doc = create_document_record(
            db=db, actor=actor,
            holder_name="Jean Pierre", document_type="DEG",
            department="Computer Science", issue_year=2026,
            grade_class="First Class", source_file=_mock_pdf_upload(),
            holder_email="holder@example.com",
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
        patch("app.services.document_service.sign_document_for_institution", return_value="sig_base64") as sign,
        patch("app.services.document_service.embed_qr_in_pdf", return_value=b"stamped-pdf-bytes"),
        patch("app.services.document_service.write_audit_log"),
        patch("app.services.document_service.storage"),
        patch("app.services.document_service.read_upload_bytes", return_value=b"%PDF-1.4 test content"),
        patch("app.services.document_service.validate_pdf_content"),
    ):
        doc = create_document_record(
            db=db, actor=actor,
            holder_name="Marie Claire", document_type="DEG",
            department="Data Science", issue_year=2026,
            grade_class=None, source_file=_mock_pdf_upload(),
            holder_email="holder@example.com",
        )

    assert doc.status == DocumentStatus.active
    assert doc.signature == "sig_base64"
    assert doc.stamped_file_sha256 is not None
    # Signature must bind to the stamped (official) PDF hash, not the original upload.
    assert sign.call_args.kwargs["file_sha256"] == doc.stamped_file_sha256
    assert sign.call_args.kwargs["file_sha256"] != doc.file_sha256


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
    q.with_for_update.return_value = q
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
        patch("app.services.document_service.read_upload_bytes", return_value=b"%PDF-1.4 test content"),
        patch("app.services.document_service.validate_pdf_content"),
    ):
        doc = create_document_record(
            db=db, actor=actor,
            holder_name="<b>Jean Pierre</b>", document_type="DEG",
            department="<span>CS</span>", issue_year=2026,
            grade_class="<script>alert(1)</script>", source_file=_mock_pdf_upload(),
            holder_email="holder@example.com",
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
    pending.code = "AUCA"
    pending.docs_issued_count = 0
    actor.institution = pending.institution

    q = MagicMock()
    q.filter.return_value = q
    q.with_for_update.return_value = q
    q.with_for_update.return_value = q
    q.first.return_value = pending
    db = MagicMock()
    db.query.return_value = q

    with (
        patch("app.services.document_service.metadata_canonical_hash", return_value="hash"),
        patch("app.services.document_service.generate_qr_bytes", return_value=b"qr"),
        patch("app.services.document_service.embed_qr_in_pdf", return_value=b"stamped-pdf-bytes"),
        patch("app.services.document_service.sign_document_for_institution", return_value="approved_sig") as sign,
        patch("app.services.document_service.write_audit_log"),
        patch("app.services.document_service.storage") as storage_mock,
    ):
        storage_mock.return_value.read.return_value = b"%PDF-1.4 test content"
        doc = approve_document_record(db, actor, pending.public_document_id)

    assert doc.status == DocumentStatus.active
    assert doc.signature == "approved_sig"
    assert doc.stamped_file_sha256 is not None
    assert doc.last_modified_by == actor.id
    assert sign.call_args.kwargs["file_sha256"] == doc.stamped_file_sha256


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
    q.with_for_update.return_value = q
    q.with_for_update.return_value = q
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
    q.with_for_update.return_value = q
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
    q.with_for_update.return_value = q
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
    q.with_for_update.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        revoke_document_record(db, actor, doc.public_document_id, "")
    assert exc.value.status_code == 400


def test_revoke_raises_404_for_different_institution():
    actor = _make_actor(role=UserRole.institution_admin)
    doc = _make_pending_doc(uuid4())  # different institution_id
    doc.status = DocumentStatus.active

    q = MagicMock()
    q.filter.return_value = q
    q.with_for_update.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        revoke_document_record(db, actor, doc.public_document_id, "reason")
    assert exc.value.status_code == 404  # indistinguishable from a missing document


def test_revoke_raises_400_if_already_revoked():
    actor = _make_actor(role=UserRole.institution_admin)
    doc = _make_pending_doc(actor.institution_id)
    doc.status = DocumentStatus.revoked

    q = MagicMock()
    q.filter.return_value = q
    q.with_for_update.return_value = q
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
    q.with_for_update.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with (
        patch("app.services.document_service.write_audit_log"),
        patch("app.services.document_service.queue_email_after_commit") as queue_email,
    ):
        revoke_document_record(db, actor, doc.public_document_id, "Test reason")

    # The holder's notice goes on the outbox (retried), not a thread that can lose it.
    queue_email.assert_called_once()
    _db, to_email, subject, body = queue_email.call_args.args
    assert to_email == doc.holder_email
    assert doc.public_document_id in subject and "Test reason" in body
    assert queue_email.call_args.kwargs["kind"] == "document_revoked"


# ─── Unit: dispute_document_record ───────────────────────────────────────────

def test_dispute_document_succeeds_on_revoked():
    doc = _make_pending_doc(uuid4())
    doc.status = DocumentStatus.revoked
    doc.holder_email = "holder@example.com"
    doc.institution = _make_institution()

    q = MagicMock()
    q.filter.return_value = q
    q.with_for_update.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with (
        patch("app.services.document_service.write_audit_log"),
        patch("threading.Thread") as mock_thread,
    ):
        mock_thread.return_value.start = MagicMock()
        result = dispute_document_record(
            db,
            doc.public_document_id,
            contact_email="holder@example.com",
        )

    assert result.status == DocumentStatus.disputed


def test_dispute_rejects_mismatched_contact_email():
    doc = _make_pending_doc(uuid4())
    doc.status = DocumentStatus.revoked
    doc.holder_email = "holder@example.com"
    doc.institution = _make_institution()

    q = MagicMock()
    q.filter.return_value = q
    q.with_for_update.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        dispute_document_record(
            db,
            doc.public_document_id,
            contact_email="someone-else@example.com",
        )
    assert exc.value.status_code == 403
    assert "does not match" in exc.value.detail


def test_dispute_rejects_when_no_holder_email_on_record():
    doc = _make_pending_doc(uuid4())
    doc.status = DocumentStatus.revoked
    doc.holder_email = None
    doc.student = None
    doc.institution = _make_institution()

    q = MagicMock()
    q.filter.return_value = q
    q.with_for_update.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        dispute_document_record(
            db,
            doc.public_document_id,
            contact_email="anyone@example.com",
        )
    assert exc.value.status_code == 403
    assert "no holder email" in exc.value.detail.lower()


def test_dispute_accepts_linked_student_email():
    doc = _make_pending_doc(uuid4())
    doc.status = DocumentStatus.revoked
    doc.holder_email = None
    doc.student = SimpleNamespace(email="student@example.com")
    doc.institution = _make_institution()

    q = MagicMock()
    q.filter.return_value = q
    q.with_for_update.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with (
        patch("app.services.document_service.write_audit_log"),
        patch("threading.Thread") as mock_thread,
    ):
        mock_thread.return_value.start = MagicMock()
        result = dispute_document_record(
            db,
            doc.public_document_id,
            contact_email="student@example.com",
        )

    assert result.status == DocumentStatus.disputed


def test_dispute_raises_400_if_not_revoked():
    doc = _make_pending_doc(uuid4())
    doc.status = DocumentStatus.active  # cannot dispute active

    q = MagicMock()
    q.filter.return_value = q
    q.with_for_update.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    with pytest.raises(HTTPException) as exc:
        dispute_document_record(db, doc.public_document_id)
    assert exc.value.status_code == 400


def test_dispute_raises_404_when_doc_not_found():
    q = MagicMock()
    q.filter.return_value = q
    q.with_for_update.return_value = q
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
        password_changed_at=datetime.now(timezone.utc),
    )


def _mock_db():
    db = MagicMock()
    db.begin_nested.return_value = MagicMock()
    db.rollback = MagicMock()
    db.commit = MagicMock()
    return db


def test_bulk_csv_template_endpoint_returns_csv(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    response = client.get("/api/v1/documents/bulk/template")
    assert response.status_code == 200
    assert "text/csv" in response.headers["content-type"]
    assert b"holder_name" in response.content
    assert b"pdf_filename" in response.content



@pytest.fixture(autouse=True)
def _isolate_billing_for_document_unit_tests(monkeypatch):
    """These DB stubs model documents only; persisted billing is tested separately."""
    monkeypatch.setattr("app.services.billing_service.assert_can_issue_document", lambda *args: None)
