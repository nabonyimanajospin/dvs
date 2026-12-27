"""What public verification returns after a record is edited behind the application's back.

Real PostgreSQL, real per-institution Ed25519 signing. Each test issues a v2 document (signed
snapshot), then changes the database directly, the way an insider or a bad migration could, and
checks the verdict and what the verifier is shown.

Summary of the guarantees tested here:
* grade/class, evidence type, holder name and evidence metadata are signed through the snapshot.
  DDVS never edits an issued document, so a live row that no longer matches the snapshot was changed
  behind its back: the document is TAMPERED and nothing from the record is shown. (Before, the edit was
  only listed in a technical field no screen displays, and the verifier saw "genuine"; edited evidence
  metadata was even displayed. More cases, such as the expiry date, are in test_signed_record_integrity.py);
* course grades are signed too, but they live on the holder's profile and may change after issue, so
  editing them never changes what the verifier sees (the signed copy) and is only reported;
* editing the snapshot itself, or copying another document's snapshot and signature onto this
  record, makes the document TAMPERED.
"""
import uuid
from datetime import datetime, timezone

import pytest

from app.models.academic_record import AcademicRecord
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.student import Student
from app.models.user import User
from app.services import verification_service as vs
from app.services.evidence_metadata import metadata_canonical_hash
from app.services.signing import (
    ensure_institution_signing_keys,
    freeze_credential_snapshot,
    sign_document_for_institution,
)

NOW = datetime.now(timezone.utc).replace(tzinfo=None)
STAMPED_HASH = "a" * 64


@pytest.fixture(autouse=True)
def _file_check_passes(monkeypatch):
    """The stored-PDF hash check is not under test here; the signature logic is."""
    monkeypatch.setattr(vs, "_stored_file_hash_is_valid", lambda row, checked_at: True)


def _issue(db, inst, issuer, student, *, public_id=None, grade="First Class", metadata=None):
    """Issue a signed v2 document exactly the way approval does."""
    public_id = public_id or f"SIG-{uuid.uuid4().hex[:10]}"
    metadata = metadata if metadata is not None else {"valid_until": "2027-01-01"}
    records = [
        {"course_code": "M101", "course_name": "Maths", "credits": 10, "grade": "A", "score": 90.0,
         "semester": "1", "academic_year": "2025"}
    ]
    snapshot = freeze_credential_snapshot(
        public_document_id=public_id, holder_name="Bea Student", document_type="DEG", department="Science",
        issue_year=2026, grade_class=grade, evidence_type="full_transcript", expires_at=None,
        stamped_file_sha256=STAMPED_HASH, file_sha256=STAMPED_HASH,
        metadata_hash=metadata_canonical_hash(metadata), institution_code=inst.code, academic_records=records,
    )
    signature = sign_document_for_institution(
        db, inst, public_id, "Bea Student", "DEG", "Science", 2026,
        file_sha256=STAMPED_HASH, metadata_hash=metadata_canonical_hash(metadata), credential_snapshot=snapshot,
    )
    doc = Document(
        public_document_id=public_id, institution_id=inst.id, holder_name="Bea Student", document_type="DEG",
        department="Science", issue_year=2026, grade_class=grade, evidence_type="full_transcript",
        document_metadata=metadata, status=DocumentStatus.active, qr_code_path="qr.png",
        stamped_pdf_key="stamped/x.pdf", stamped_file_sha256=STAMPED_HASH, file_sha256=STAMPED_HASH,
        signature=signature, credential_snapshot=snapshot, snapshot_version=2,
        created_by=issuer.id, student_id=student.id,
    )
    db.add(doc)
    db.flush()
    return doc


@pytest.fixture
def issued(db):
    inst = Institution(
        name="Signing University", code=f"SU{uuid.uuid4().hex[:4].upper()}", official_email="su@sig.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    db.add(inst)
    db.flush()
    ensure_institution_signing_keys(db, inst)
    issuer = User(email=f"reg-{uuid.uuid4().hex[:6]}@sig.test", password_hash="x", role=UserRole.registrar,
                  institution_id=inst.id, password_changed_at=NOW)
    db.add(issuer)
    db.flush()
    student = Student(institution_id=inst.id, student_number="S-1", full_name="Bea Student", created_by=issuer.id)
    db.add(student)
    db.flush()
    record = AcademicRecord(
        student_id=student.id, institution_id=inst.id, course_code="M101", course_name="Maths", credits=10,
        grade="A", score=90.0, semester="1", academic_year="2025", created_by=issuer.id,
    )
    db.add(record)
    doc = _issue(db, inst, issuer, student)
    db.flush()
    return {"db": db, "inst": inst, "issuer": issuer, "student": student, "record": record, "doc": doc}


def _verify(ctx, doc=None):
    """What someone sees after entering the holder's one-time code; without it every detail is masked."""
    ctx["db"].flush()
    ctx["db"].expire_all()
    return vs.verify_document_and_log(
        db=ctx["db"], public_document_id=(doc or ctx["doc"]).public_document_id,
        requester_ip="127.0.0.1", user_agent="pytest", otp_unlocked=True,
    )


def test_untouched_document_verifies_and_reports_no_divergence(issued):
    result = _verify(issued)
    assert result["status"] == vs.OUTCOME_VERIFIED
    assert result["grade_class"] == "First Class"
    assert result["snapshot_diverged_fields"] == []


def _assert_tampered_and_nothing_shown(result):
    assert result["status"] == vs.OUTCOME_TAMPERED
    assert "changed after the institution signed it" in result["reason"]
    for field in ("holder_name", "grade_class", "evidence_type", "document_metadata"):
        assert field not in result


def test_edited_grade_class_makes_the_document_tampered(issued):
    issued["doc"].grade_class = "Third Class"
    _assert_tampered_and_nothing_shown(_verify(issued))


def test_edited_evidence_type_makes_the_document_tampered(issued):
    issued["doc"].evidence_type = "membership"
    _assert_tampered_and_nothing_shown(_verify(issued))


def test_edited_holder_name_makes_the_document_tampered(issued):
    issued["doc"].holder_name = "Someone Else"
    _assert_tampered_and_nothing_shown(_verify(issued))


def test_edited_course_grade_is_not_shown_and_is_reported(issued):
    issued["record"].grade = "F"
    issued["record"].score = 10.0
    result = _verify(issued)
    assert result["status"] == vs.OUTCOME_VERIFIED
    assert [r["grade"] for r in result["academic_records"]] == ["A"]
    assert "academic_records" in result["snapshot_diverged_fields"]


def test_edited_metadata_makes_the_document_tampered(issued):
    """Evidence metadata is displayed from the live row, so an edit must never reach a verifier as genuine."""
    issued["doc"].document_metadata = {"valid_until": "2099-12-31"}
    _assert_tampered_and_nothing_shown(_verify(issued))


def test_edited_snapshot_makes_the_document_tampered(issued):
    issued["doc"].credential_snapshot = issued["doc"].credential_snapshot.replace("First Class", "Distinction")
    assert _verify(issued)["status"] == vs.OUTCOME_TAMPERED


def test_snapshot_and_signature_copied_from_another_document_is_tampered(issued):
    """A valid (snapshot, signature) pair for document A pasted onto document B."""
    db = issued["db"]
    other = _issue(db, issued["inst"], issued["issuer"], issued["student"], grade="Distinction")
    victim = issued["doc"]
    assert _verify(issued, other)["status"] == vs.OUTCOME_VERIFIED  # the source is genuine

    victim.credential_snapshot = other.credential_snapshot
    victim.signature = other.signature
    assert _verify(issued, victim)["status"] == vs.OUTCOME_TAMPERED


def test_missing_signature_is_tampered(issued):
    issued["doc"].signature = None
    assert _verify(issued)["status"] == vs.OUTCOME_TAMPERED
