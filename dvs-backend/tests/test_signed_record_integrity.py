"""What a verifier is told after someone changes a document directly in the database (real PostgreSQL, real keys).

Documents are issued here exactly as DDVS issues them: a frozen snapshot of the certified claims, signed with the
institution's Ed25519 key. Each test then edits the stored row behind the application's back, the way someone with
database access would, and checks the public answer. Also covered: the REPLACED answer for a corrected document,
the clearer answer for a re-saved PDF, and the record of how each check was made.
"""
import hashlib
import io
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app.core.database import get_db
from app.main import app
from app.models.academic_record import AcademicRecord
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import VerificationLog
from app.models.student import Student
from app.models.user import User
from app.services import verification_service
from app.services.evidence_metadata import metadata_canonical_hash
from app.services.integrity_service import run_integrity_check
from app.services.signing import freeze_credential_snapshot, sign_document_for_institution, signed_record_mismatches
from app.services.storage import stamped_storage_key
from app.services.verification_service import verify_document_and_log

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


class FakeStorage:
    """Stands in for object storage: the stamped PDFs the tests issue, by key."""

    def __init__(self):
        self.files: dict[str, bytes] = {}

    def read(self, key: str) -> bytes:
        return self.files[key]


@pytest.fixture
def files(monkeypatch):
    fake = FakeStorage()
    monkeypatch.setattr(verification_service, "storage", lambda: fake)
    return fake


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:6].upper()
    inst = Institution(name=f"Signed College {tag}", code=f"SC{tag[:4]}", official_email=f"office-{tag}@example.org",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    admin = User(email=f"admin-{tag}@example.org", password_hash="x", role=UserRole.institution_admin,
                 institution_id=inst.id, password_changed_at=NOW)
    db.add(admin)
    db.flush()
    student = Student(institution_id=inst.id, student_number=f"S-{tag}", full_name="Aline Mukamana", created_by=admin.id)
    db.add(student)
    db.flush()
    db.add(AcademicRecord(student_id=student.id, institution_id=inst.id, course_code="SE101", course_name="Software Design",
                          credits=5, grade="A", score=91.0, semester="1", academic_year="2025", created_by=admin.id))
    db.flush()
    db.refresh(student)
    return {"db": db, "inst": inst, "admin": admin, "student": student}


def _issue(world, files, *, metadata=None, expires_at=None, grade_class="First Class", status=DocumentStatus.active,
           holder_name="Aline Mukamana", student=True):
    """Issue one document the way DDVS does on approval: stamped file, frozen snapshot, signature over it."""
    db, inst = world["db"], world["inst"]
    public_id = f"{inst.code}-DIP-2026-{uuid.uuid4().hex[:12].upper()}"
    original = f"%PDF-1.4 original {public_id}".encode()
    stamped = f"%PDF-1.4 stamped {public_id}".encode()
    stamped_hash = hashlib.sha256(stamped).hexdigest()
    original_hash = hashlib.sha256(original).hexdigest()
    meta = dict(metadata or {})
    records = []
    if student:
        records = [{"course_code": r.course_code, "course_name": r.course_name, "credits": r.credits, "grade": r.grade,
                    "score": r.score, "semester": r.semester, "academic_year": r.academic_year}
                   for r in world["student"].academic_records]
    snapshot = freeze_credential_snapshot(
        public_document_id=public_id, holder_name=holder_name, document_type="DIP", department="Software Engineering",
        issue_year=2026, grade_class=grade_class, evidence_type="full_transcript", expires_at=expires_at,
        stamped_file_sha256=stamped_hash, file_sha256=original_hash, metadata_hash=metadata_canonical_hash(meta),
        institution_code=inst.code, academic_records=records,
    )
    signature = sign_document_for_institution(
        db=db, institution=inst, public_document_id=public_id, holder_name=holder_name, document_type="DIP",
        department="Software Engineering", issue_year=2026, credential_snapshot=snapshot,
    )
    stamped_key = f"{public_id}_stamped.pdf"
    files.files[stamped_storage_key(stamped_key)] = stamped
    row = Document(
        public_document_id=public_id, institution_id=inst.id, holder_name=holder_name, document_type="DIP",
        department="Software Engineering", issue_year=2026, grade_class=grade_class, evidence_type="full_transcript",
        document_metadata=meta, status=status, expires_at=expires_at, qr_code_path="qr.png",
        file_sha256=original_hash, stamped_pdf_key=stamped_key, stamped_file_sha256=stamped_hash,
        signature=signature, credential_snapshot=snapshot, snapshot_version=2, created_by=world["admin"].id,
        student_id=world["student"].id if student else None,
    )
    db.add(row)
    db.commit()
    return row


def _verify(db, public_id, ip=None, method=None):
    db.expire_all()  # read the row as it is stored now, not as this session remembers it
    return verify_document_and_log(db=db, public_document_id=public_id, requester_ip=ip or uuid.uuid4().hex[:12],
                                   user_agent="pytest", method=method)


def _edit_row(db, public_id, **values):
    """Change the stored row directly, bypassing DDVS, as someone with database access could."""
    db.execute(update(Document).where(Document.public_document_id == public_id).values(**values))
    db.commit()


# --- the signed record ----------------------------------------------------------------------------------------

def test_a_genuine_document_verifies_and_shows_the_signed_values(world, files):
    doc = _issue(world, files, metadata={"gpa": "3.9"}, expires_at=NOW + timedelta(days=400))
    result = _verify(world["db"], doc.public_document_id)
    assert result["status"] == "VERIFIED", result
    assert result["document_type"] == "Dip"  # read from the signed snapshot
    assert signed_record_mismatches(doc) == []


@pytest.mark.parametrize("field,value", [
    ("grade_class", "Distinction"),
    ("evidence_type", "completion"),
    ("document_metadata", {"gpa": "4.0"}),
    ("expires_at", NOW + timedelta(days=4000)),
    ("holder_name", "Someone Else"),
    ("department", "Medicine"),
    ("issue_year", 2019),
    ("document_type", "DEG"),
])
def test_changing_a_signed_field_in_the_database_is_reported_as_tampered(world, files, field, value):
    doc = _issue(world, files, metadata={"gpa": "3.9"}, expires_at=NOW + timedelta(days=400))
    _edit_row(world["db"], doc.public_document_id, **{field: value})
    result = _verify(world["db"], doc.public_document_id)
    assert result["status"] == "TAMPERED", (field, result)
    assert "changed after the institution signed it" in result["reason"]
    assert "holder_name" not in result  # nothing about the record is shown for a tampered document


def test_swapping_the_stored_file_and_its_fingerprint_together_is_still_caught(world, files):
    doc = _issue(world, files)
    forged = b"%PDF-1.4 a forged certificate"
    files.files[stamped_storage_key(doc.stamped_pdf_key)] = forged
    _edit_row(world["db"], doc.public_document_id, stamped_file_sha256=hashlib.sha256(forged).hexdigest(),
              file_hash_checked_at=None)
    assert _verify(world["db"], doc.public_document_id)["status"] == "TAMPERED"


def test_removing_the_expiry_date_cannot_bring_an_expired_document_back(world, files):
    doc = _issue(world, files, expires_at=NOW - timedelta(days=1))
    assert _verify(world["db"], doc.public_document_id)["status"] == "EXPIRED"
    _edit_row(world["db"], doc.public_document_id, expires_at=None, status=DocumentStatus.active)
    assert _verify(world["db"], doc.public_document_id)["status"] == "TAMPERED"


def test_a_later_change_to_the_holders_course_grades_does_not_change_what_verifiers_see(world, files):
    doc = _issue(world, files)
    world["db"].execute(update(AcademicRecord).where(AcademicRecord.student_id == world["student"].id).values(grade="F"))
    world["db"].commit()
    result = verify_document_and_log(world["db"], doc.public_document_id, "203.0.113.9", "test", otp_unlocked=True)
    assert result["status"] == "VERIFIED"  # grades live on the profile and may change after issue
    assert [r["grade"] for r in result["academic_records"]] == ["A"]  # the signed copy is what is shown


def test_an_older_document_without_a_snapshot_keeps_its_original_checks(world, files):
    """Documents signed before snapshots existed are judged exactly as before; nothing about them changes."""
    db, inst = world["db"], world["inst"]
    public_id = f"{inst.code}-DIP-2025-{uuid.uuid4().hex[:12].upper()}"
    signature = sign_document_for_institution(db=db, institution=inst, public_document_id=public_id, holder_name="Old Holder",
                                              document_type="DIP", department="Arts", issue_year=2025,
                                              metadata_hash=metadata_canonical_hash({}))
    db.add(Document(public_document_id=public_id, institution_id=inst.id, holder_name="Old Holder", document_type="DIP",
                    department="Arts", issue_year=2025, grade_class="Pass", document_metadata={},
                    status=DocumentStatus.active, qr_code_path="qr.png", signature=signature, created_by=world["admin"].id))
    db.commit()
    assert _verify(db, public_id)["status"] == "VERIFIED"


def test_the_integrity_check_names_what_was_changed(world, files):
    doc = _issue(world, files, expires_at=NOW + timedelta(days=30))
    _edit_row(world["db"], doc.public_document_id, expires_at=NOW + timedelta(days=3000))
    world["db"].expire_all()
    report = run_integrity_check(world["db"], world["admin"])
    finding = next(item for item in report["findings"] if item["public_document_id"] == doc.public_document_id)
    assert finding["kind"] == "tampered"
    assert "expires at" in finding["reason"]


# --- replaced documents ---------------------------------------------------------------------------------------

def _revoke(db, doc):
    _edit_row(db, doc.public_document_id, status=DocumentStatus.revoked, revoked_at=NOW,
              revoke_reason="Superseded by correction/reissue: wrong department")


def test_a_corrected_document_points_to_its_replacement(world, files):
    old = _issue(world, files)
    _revoke(world["db"], old)
    new = _issue(world, files, metadata={"reissue_of": old.public_document_id, "reissue_reason": "wrong department"})
    result = _verify(world["db"], old.public_document_id)
    assert result["status"] == "REPLACED"
    assert result["replaced_by"] == new.public_document_id
    assert _verify(world["db"], new.public_document_id)["status"] == "VERIFIED"


def test_a_replacement_still_waiting_for_approval_is_not_revealed(world, files):
    old = _issue(world, files)
    _revoke(world["db"], old)
    _issue(world, files, metadata={"reissue_of": old.public_document_id}, status=DocumentStatus.pending_approval)
    result = _verify(world["db"], old.public_document_id)
    assert result["status"] == "REVOKED"
    assert "replaced_by" not in result


def test_another_institution_cannot_claim_to_replace_a_document(world, files, db):
    old = _issue(world, files)
    _revoke(db, old)
    tag = uuid.uuid4().hex[:6].upper()
    other = Institution(name=f"Other {tag}", code=f"OT{tag[:4]}", official_email=f"o-{tag}@example.org",
                        status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(other)
    db.flush()
    other_world = {**world, "inst": other}
    _issue(other_world, files, metadata={"reissue_of": old.public_document_id}, student=False)
    assert _verify(db, old.public_document_id)["status"] == "REVOKED"


def test_a_plain_revocation_is_still_revoked(world, files):
    doc = _issue(world, files)
    _revoke(world["db"], doc)
    assert _verify(world["db"], doc.public_document_id)["status"] == "REVOKED"


# --- how the check was made -----------------------------------------------------------------------------------

@pytest.mark.parametrize("given,stored", [("qr", "qr"), ("id", "id"), ("link", "link"), ("something", None), (None, None)])
def test_the_log_records_how_the_check_was_made(world, files, given, stored):
    doc = _issue(world, files)
    ip = uuid.uuid4().hex[:12]
    _verify(world["db"], doc.public_document_id, ip=ip, method=given)
    log = world["db"].query(VerificationLog).filter(VerificationLog.requester_ip == ip).one()
    assert log.method == stored


# --- over HTTP: the public answer keeps its new fields ---------------------------------------------------------

@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def test_the_public_api_returns_replaced_with_the_new_id_and_records_the_way_in(world, files, client):
    old = _issue(world, files)
    _revoke(world["db"], old)
    new = _issue(world, files, metadata={"reissue_of": old.public_document_id})
    response = client.get(f"/api/v1/verification/{old.public_document_id}", params={"via": "qr"})
    data = response.json()["data"]
    assert data["status"] == "REPLACED"
    assert data["replaced_by"] == new.public_document_id
    log = world["db"].query(VerificationLog).filter(VerificationLog.public_document_id == old.public_document_id).one()
    assert log.method == "qr"


def test_an_unknown_way_in_is_ignored_not_refused(world, files, client):
    doc = _issue(world, files)
    response = client.get(f"/api/v1/verification/{doc.public_document_id}", params={"via": "x" * 500})
    assert response.status_code == 200
    assert response.json()["data"]["status"] == "VERIFIED"


def _pdf_showing(text: str) -> bytes:
    from reportlab.pdfgen import canvas

    buffer = io.BytesIO()
    page = canvas.Canvas(buffer)
    page.drawString(72, 720, text)
    page.save()
    return buffer.getvalue()


def test_a_resaved_copy_of_a_real_document_gets_a_plain_answer_and_a_way_forward(world, files, client):
    doc = _issue(world, files)
    copy = _pdf_showing(f"Document ID: {doc.public_document_id}")  # names the document but is not the issued file
    response = client.post("/api/v1/verification/verify-file", files={"file": ("copy.pdf", copy, "application/pdf")})
    data = response.json()["data"]
    assert data["status"] == "TAMPERED"  # this copy still cannot be confirmed
    assert data["file_differs"] is True
    assert data["public_document_id"] == doc.public_document_id
    assert "re-saved" in data["reason"]
    log = world["db"].query(VerificationLog).filter(VerificationLog.public_document_id == doc.public_document_id).one()
    assert log.method == "file"
