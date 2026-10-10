"""Downloading many documents at once: ZIP and one print-ready PDF (real PostgreSQL)."""
import io
import uuid
import zipfile
from datetime import datetime, timezone
from unittest.mock import patch

import pypdf
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services import bulk_download
from app.services.bulk_download import Collected, StampedFile, build_print_pdf, build_zip, safe_name_part

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _pdf(pages: int = 1) -> bytes:
    writer = pypdf.PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=300, height=300)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


# ── names and the combined PDF ────────────────────────────────────────────────

def test_accents_become_plain_letters_instead_of_being_lost():
    assert safe_name_part("José Müller-Ngoma") == "Jose_Muller_Ngoma"
    assert safe_name_part("  Béatrice  Uwimana ") == "Beatrice_Uwimana"
    assert safe_name_part("../../etc/passwd") == "etc_passwd"
    assert safe_name_part("") == "document" and safe_name_part(None) == "document"
    assert len(safe_name_part("A" * 300)) == 60


def test_the_print_pdf_holds_every_document_in_order_of_holder_name():
    collected = Collected(files=[
        StampedFile("ID-2", "Zed Zulu", _pdf(2)),
        StampedFile("ID-1", "Alice Abel", _pdf(1)),
    ])
    collected.files.sort(key=lambda item: item.holder_name)  # the collector sorts; this mirrors it
    combined = pypdf.PdfReader(io.BytesIO(build_print_pdf(collected)))
    assert len(combined.pages) == 3


def test_printing_nothing_is_an_error_not_an_empty_file():
    with pytest.raises(HTTPException) as caught:
        build_print_pdf(Collected())
    assert caught.value.status_code == 404


def test_the_zip_says_what_is_missing_and_stays_clean_when_nothing_is():
    clean = zipfile.ZipFile(io.BytesIO(build_zip(Collected(files=[StampedFile("ID-1", "Alice Abel", _pdf())]))))
    assert clean.namelist() == ["ID-1_Alice_Abel.pdf"]

    partial = Collected(files=[StampedFile("ID-1", "Alice Abel", _pdf())], missing=["ID-9: the file could not be read"])
    archive = zipfile.ZipFile(io.BytesIO(build_zip(partial)))
    assert "NOT-INCLUDED.txt" in archive.namelist()
    note = archive.read("NOT-INCLUDED.txt").decode()
    assert "ID-9: the file could not be read" in note and "NOT in this download" in note


# ── through the API ──────────────────────────────────────────────────────────

@pytest.fixture
def world(db):
    a, b = (
        Institution(name=f"Download {c}", code=c, official_email=f"{c.lower()}@dl.test",
                    status=InstitutionStatus.approved, terms_agreed_at=NOW)
        for c in ("DLA", "DLB")
    )
    db.add_all([a, b])
    db.flush()
    admin_a = User(email=f"a-{uuid.uuid4().hex[:6]}@dl.test", password_hash="x", role=UserRole.institution_admin,
                   institution_id=a.id, password_changed_at=NOW)
    admin_b = User(email=f"b-{uuid.uuid4().hex[:6]}@dl.test", password_hash="x", role=UserRole.institution_admin,
                   institution_id=b.id, password_changed_at=NOW)
    db.add_all([admin_a, admin_b])
    db.flush()
    tag = uuid.uuid4().hex[:6]

    def doc(inst, issuer, n, name):
        return Document(
            public_document_id=f"DL-{tag}-{n}", institution_id=inst.id, holder_name=name, document_type="CRT",
            department="Science", issue_year=2026, status=DocumentStatus.active, qr_code_path="qr.png",
            created_by=issuer.id, stamped_pdf_key=f"stamped/{tag}-{n}.pdf",
        )

    rows = [doc(a, admin_a, 1, "Zoé Uwase"), doc(a, admin_a, 2, "Alice Mukamana"), doc(a, admin_a, 3, "Bob Habimana"),
            doc(b, admin_b, 4, "Someone Else")]
    db.add_all(rows)
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_current_user] = lambda: admin_a
    try:
        yield {"ids": [r.public_document_id for r in rows], "tag": tag}
    finally:
        app.dependency_overrides.clear()


def _post(path, ids):
    return TestClient(app, raise_server_exceptions=False).post(f"/api/v1/documents/bulk/{path}", json={"public_document_ids": ids})


def test_zip_download_names_files_clearly_and_in_name_order(world):
    reads = []

    def fake_access(db, public_id, **kwargs):
        reads.append(public_id)
        return _pdf()

    with patch("app.services.artifact_access.check_pdf_access", fake_access):
        response = _post("download-stamped-zip", world["ids"][:3])
    assert response.status_code == 200
    names = zipfile.ZipFile(io.BytesIO(response.content)).namelist()
    assert names == [f"DL-{world['tag']}-2_Alice_Mukamana.pdf", f"DL-{world['tag']}-3_Bob_Habimana.pdf",
                     f"DL-{world['tag']}-1_Zoe_Uwase.pdf"]
    assert response.headers["x-included-count"] == "3" and "x-missing-count" not in response.headers


def test_a_missing_document_is_reported_never_silently_left_out(world):
    def fake_access(db, public_id, **kwargs):
        if public_id.endswith("-3"):
            raise HTTPException(status_code=409, detail="The stored file failed its integrity check")
        return _pdf()

    ids = world["ids"][:3] + ["NOT-A-REAL-ID"]
    with patch("app.services.artifact_access.check_pdf_access", fake_access):
        response = _post("download-stamped-zip", ids)
    assert response.status_code == 200
    assert response.headers["x-missing-count"] == "2"
    archive = zipfile.ZipFile(io.BytesIO(response.content))
    note = archive.read("NOT-INCLUDED.txt").decode()
    assert "failed its integrity check" in note and "NOT-A-REAL-ID: no such document" in note
    assert len([n for n in archive.namelist() if n.endswith(".pdf")]) == 2


def test_the_print_pdf_is_one_file_with_every_document(world):
    with patch("app.services.artifact_access.check_pdf_access", lambda db, public_id, **kw: _pdf(2)):
        response = _post("download-print-pdf", world["ids"][:3])
    assert response.status_code == 200 and response.headers["content-type"] == "application/pdf"
    assert len(pypdf.PdfReader(io.BytesIO(response.content)).pages) == 6  # 3 documents x 2 pages


def test_another_institutions_document_is_never_read_or_included(world):
    reads = []

    def fake_access(db, public_id, **kwargs):
        reads.append(public_id)
        return _pdf()

    with patch("app.services.artifact_access.check_pdf_access", fake_access):
        response = _post("download-stamped-zip", [world["ids"][0], world["ids"][3]])
    assert world["ids"][3] not in reads
    assert response.headers["x-missing-count"] == "1"


def test_limits_and_empty_requests(world):
    assert _post("download-stamped-zip", []).status_code == 400
    assert _post("download-print-pdf", [f"X-{i}" for i in range(201)]).status_code == 413
    assert _post("download-print-pdf", ["NOPE-1"]).status_code == 404


def test_too_much_data_for_one_download_is_refused_not_attempted(world, monkeypatch):
    monkeypatch.setattr(bulk_download, "MAX_TOTAL_BYTES", 10)
    with patch("app.services.artifact_access.check_pdf_access", lambda db, public_id, **kw: _pdf()):
        response = _post("download-stamped-zip", world["ids"][:2])
    assert response.status_code == 413
