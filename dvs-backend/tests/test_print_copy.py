"""A print copy is never mistaken for an altered document, and a single document's print file IS the issued file.

Background: one document registered through the bulk screen and downloaded with "one PDF to print" was uploaded to
the checker, which said "not the exact file" while the check by number said genuine. Both answers were right about
bytes, but the person had no way to know the print file is a new file. (real PostgreSQL for the endpoint tests)
"""
import io
import uuid
from datetime import datetime, timezone

import pypdf
import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import VerificationLog
from app.models.user import User
from app.services.bulk_download import Collected, StampedFile, build_print_pdf, print_pack_document_ids

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _pdf(text_marker: str = "") -> bytes:
    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=300, height=300)
    if text_marker:
        writer.add_metadata({"/Keywords": text_marker})
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def test_printing_one_document_hands_over_the_issued_file_byte_for_byte():
    issued = _pdf("one")
    assert build_print_pdf(Collected(files=[StampedFile("ID-1", "Alice", issued)])) == issued


def test_a_print_copy_of_several_documents_names_them_and_is_recognised():
    pack = build_print_pdf(Collected(files=[StampedFile("AAA-1", "Alice", _pdf("a")), StampedFile("BBB-2", "Bob", _pdf("b"))]))
    assert print_pack_document_ids(pack) == ["AAA-1", "BBB-2"]
    assert "print copy" in (pypdf.PdfReader(io.BytesIO(pack)).metadata.title or "").lower()


def test_ordinary_files_and_junk_are_not_print_copies():
    assert print_pack_document_ids(_pdf()) is None
    assert print_pack_document_ids(b"not a pdf at all") is None


@pytest.fixture
def two_documents(db):
    tag = uuid.uuid4().hex[:6].upper()
    inst = Institution(name=f"Print College {tag}", code=f"PC{tag}", official_email=f"pc-{tag.lower()}@print.test",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    staff = User(email=f"staff-{tag.lower()}@print.test", password_hash="x", role=UserRole.institution_admin,
                 institution_id=inst.id, password_changed_at=NOW)
    db.add(staff)
    db.flush()
    ids = [f"PC{tag}-DEG-2026-{n}" for n in (1, 2)]
    for public_id in ids:
        db.add(Document(public_document_id=public_id, institution_id=inst.id, holder_name="Holder", document_type="DEG",
                        department="Science", issue_year=2026, status=DocumentStatus.active, qr_code_path="qr.png",
                        created_by=staff.id, stamped_file_sha256=uuid.uuid4().hex * 2))
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    try:
        yield ids
    finally:
        app.dependency_overrides.clear()


def test_uploading_a_print_copy_explains_it_and_is_not_counted_as_tampering(db, two_documents, monkeypatch):
    from app.api.v1.endpoints import verification as verification_endpoints

    # Not part of what is tested here, and it must not use up the shared upload allowance other tests count on.
    monkeypatch.setattr(verification_endpoints._verify_file_limiter, "allow_request", lambda _ip: True)
    pack = build_print_pdf(Collected(files=[
        StampedFile(two_documents[0], "Alice", _pdf("a")),
        StampedFile(two_documents[1], "Bob", _pdf("b")),
        StampedFile("NOT-A-REAL-DOC-1", "Ghost", _pdf("c")),
    ]))
    response = TestClient(app, raise_server_exceptions=False).post(
        "/api/v1/verification/verify-file", files={"file": ("to_print.pdf", pack, "application/pdf")}
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["status"] == "PRINT_COPY"
    assert data["document_ids"] == two_documents  # only real documents, in the order they were printed
    assert "print copy" in data["reason"].lower()

    outcomes = {
        row.outcome
        for row in db.query(VerificationLog).filter(VerificationLog.public_document_id.in_(two_documents))
    }
    assert outcomes == {"PRINT_COPY"}
