"""The tamper check over an institution's issued documents (read-only, paged, audited)."""
import io
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from pypdf import PdfWriter
from reportlab.pdfgen import canvas

from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.user import User
from app.services import integrity_service
from app.services.integrity_service import run_integrity_check
from app.services.verification_service import OUTCOME_STORAGE_UNAVAILABLE, OUTCOME_TAMPERED

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _blank_pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _text_pdf() -> bytes:
    out = io.BytesIO()
    pdf = canvas.Canvas(out)
    pdf.drawString(100, 700, "Certificate")
    pdf.save()
    return out.getvalue()


@pytest.fixture
def setup(db):
    inst = Institution(
        name="Integrity University", code=f"IU{uuid.uuid4().hex[:4].upper()}", official_email="iu@integrity.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    db.add(inst)
    db.flush()
    admin = User(email=f"a-{uuid.uuid4().hex[:6]}@integrity.test", password_hash="x", role=UserRole.institution_admin,
                 institution_id=inst.id, password_changed_at=NOW)
    db.add(admin)
    db.flush()
    return db, inst, admin


def _doc(db, inst, admin, name, *, status=DocumentStatus.active, minutes=0):
    row = Document(
        public_document_id=f"IU-{uuid.uuid4().hex[:10]}", institution_id=inst.id, holder_name=name, document_type="CRT",
        department="Technology", issue_year=2026, status=status, qr_code_path="p", created_by=admin.id,
        file_object_key=f"orig-{uuid.uuid4().hex[:6]}.pdf", created_at=NOW + timedelta(minutes=minutes),
    )
    db.add(row)
    db.flush()
    return row


class _Store:
    def __init__(self, files):
        self.files = files

    def read(self, key):
        return self.files[key]


def test_each_kind_of_problem_is_found_and_good_documents_are_counted(setup, monkeypatch):
    db, inst, admin = setup
    fine = _doc(db, inst, admin, "Fine Person", minutes=1)
    changed = _doc(db, inst, admin, "Changed File", minutes=2)
    away = _doc(db, inst, admin, "Storage Away", minutes=3)
    blank = _doc(db, inst, admin, "Blank Original", minutes=4)
    _doc(db, inst, admin, "Revoked One", status=DocumentStatus.revoked, minutes=5)    # not a live credential
    _doc(db, inst, admin, "Waiting One", status=DocumentStatus.pending_approval, minutes=6)  # not issued yet

    verdicts = {
        changed.public_document_id: {"status": OUTCOME_TAMPERED, "reason": "The PDF file does not match its registered hash."},
        away.public_document_id: {"status": OUTCOME_STORAGE_UNAVAILABLE, "reason": "storage"},
    }
    monkeypatch.setattr(integrity_service, "_issued_authenticity", lambda row, now: verdicts.get(row.public_document_id))
    monkeypatch.setattr(integrity_service, "storage", lambda: _Store({
        fine.file_object_key: _text_pdf(), blank.file_object_key: _blank_pdf(),
    }))

    result = run_integrity_check(db, admin, offset=0, limit=100)

    assert result["total"] == 4, "only live issued documents are checked"
    assert (result["checked"], result["fine"], result["tampered"], result["blank"], result["unreadable"]) == (4, 1, 1, 1, 1)
    assert result["next_offset"] is None
    by_name = {item["holder_name"]: item for item in result["findings"]}
    assert by_name["Changed File"]["kind"] == "tampered" and "registered hash" in by_name["Changed File"]["reason"]
    assert "No edit of this record is recorded" in by_name["Changed File"]["reason"], "the history is part of the explanation"
    assert by_name["Storage Away"]["kind"] == "unreadable"
    assert by_name["Blank Original"]["kind"] == "blank"
    assert "Fine Person" not in by_name


def test_a_large_institution_is_checked_a_page_at_a_time(setup, monkeypatch):
    db, inst, admin = setup
    rows = [_doc(db, inst, admin, f"Person {i}", minutes=i) for i in range(5)]
    monkeypatch.setattr(integrity_service, "_issued_authenticity", lambda row, now: None)
    monkeypatch.setattr(integrity_service, "storage", lambda: _Store({row.file_object_key: _text_pdf() for row in rows}))

    first = run_integrity_check(db, admin, offset=0, limit=2)
    assert (first["checked"], first["next_offset"], first["total"]) == (2, 2, 5)
    second = run_integrity_check(db, admin, offset=first["next_offset"], limit=2)
    assert (second["checked"], second["next_offset"]) == (2, 4)
    last = run_integrity_check(db, admin, offset=second["next_offset"], limit=2)
    assert (last["checked"], last["next_offset"], last["fine"]) == (1, None, 1)


def test_the_check_only_looks_at_its_own_institution_and_leaves_an_audit_entry(setup, monkeypatch):
    db, inst, admin = setup
    other = Institution(name="Other University", code=f"OU{uuid.uuid4().hex[:4].upper()}", official_email="ou@integrity.test",
                        status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(other)
    db.flush()
    stranger = User(email=f"s-{uuid.uuid4().hex[:6]}@integrity.test", password_hash="x", role=UserRole.institution_admin,
                    institution_id=other.id, password_changed_at=NOW)
    db.add(stranger)
    db.flush()
    mine = _doc(db, inst, admin, "Mine")
    _doc(db, other, stranger, "Not Mine")
    monkeypatch.setattr(integrity_service, "_issued_authenticity", lambda row, now: None)
    monkeypatch.setattr(integrity_service, "storage", lambda: _Store({mine.file_object_key: _text_pdf()}))

    result = run_integrity_check(db, admin)
    assert result["total"] == 1
    assert db.query(AuditLog).filter_by(action="integrity.check_run", target_id=str(inst.id)).count() == 1


def test_a_document_with_no_stored_file_is_counted_as_record_only(setup, monkeypatch):
    db, inst, admin = setup
    row = _doc(db, inst, admin, "No File Held")
    row.file_object_key = None
    db.flush()
    monkeypatch.setattr(integrity_service, "_issued_authenticity", lambda r, now: None)
    monkeypatch.setattr(integrity_service, "storage", lambda: _Store({}))
    result = run_integrity_check(db, admin)
    assert (result["fine"], result["record_only"]) == (1, 1)


def test_an_edit_after_signing_is_named_as_the_likely_cause(setup, monkeypatch):
    db, inst, admin = setup
    row = _doc(db, inst, admin, "Edited Later")
    row.last_modified_at = NOW
    db.flush()
    monkeypatch.setattr(integrity_service, "_issued_authenticity", lambda r, now: {"status": OUTCOME_TAMPERED, "reason": "Signature does not match."})
    monkeypatch.setattr(integrity_service, "storage", lambda: _Store({row.file_object_key: _text_pdf()}))
    finding = run_integrity_check(db, admin)["findings"][0]
    assert "was edited on" in finding["reason"]
