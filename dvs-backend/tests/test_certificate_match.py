"""Certificate pairing: certain matches only, and no new students."""

import io
import json
import zipfile
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.api.v1.endpoints import documents as document_endpoints
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.services.certificate_batch_service import rows_from_assignments
from app.services.certificate_match import (
    CertificateFile,
    RegisteredPerson,
    analyse_certificates,
    compare_names,
    extract_pdf_text,
)


def _person(number: str, name: str, email: str, department: str = "Technology") -> RegisteredPerson:
    return RegisteredPerson(number, name, email, department)


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


ALINE = _person("KLI-STU-2022-0047", "Aline Mukamana", "aline.mukamana@example.test")
JEAN_A = _person("KLI-STU-2024-0008", "Jean Claude Niyonzima", "jean.claude.niyonzima@example.test")
JEAN_B = _person("KLI-STU-2024-0019", "Jean Claude Niyonzima", "jc.niyonzima@example.test", "Business")


def _file(name: str, text: str, content: bytes | None = None) -> CertificateFile:
    return CertificateFile(filename=name, content=content or f"pdf-{name}-{text}".encode(), text=text)


def _decision(files, people):
    return {row["filename"]: row for row in analyse_certificates(files, people)}


def test_compare_names_accepts_order_case_and_hyphens_only():
    assert compare_names("Aline Mukamana", "Aline Mukamana")[0] == "same"
    assert compare_names("Mukamana Aline", "Aline Mukamana")[0] == "same"
    assert compare_names("JEAN-CLAUDE NIYONZIMA", "Jean Claude Niyonzima")[0] == "same"
    assert compare_names("Jean Niyonzima", "Jean Claude Niyonzima")[0] == "partial"
    relation, confidence, _reason = compare_names("Aline Mukamna", "Aline Mukamana")
    assert relation == "typo"
    assert confidence < 95


def test_same_name_needs_a_student_id_and_a_shorter_name_is_not_automatic():
    files = [
        _file("jean.pdf", "Name: JEAN-CLAUDE NIYONZIMA"),
        _file("short.pdf", "Name: Jean Niyonzima"),
    ]
    decided = _decision(files, [JEAN_A, JEAN_B])
    assert decided["jean.pdf"]["decision"] == "ambiguous"
    assert {item["student_number"] for item in decided["jean.pdf"]["alternatives"]} == {
        JEAN_A.student_number,
        JEAN_B.student_number,
    }
    assert decided["short.pdf"]["decision"] != "matched"


def test_one_registered_long_name_is_review_when_the_middle_name_is_missing():
    decided = _decision([_file("short.pdf", "Name: Jean Niyonzima")], [JEAN_A])
    assert decided["short.pdf"]["decision"] == "review"


def test_reordered_name_matches_the_only_person():
    decided = _decision([_file("aline.pdf", "Name: Mukamana Aline")], [ALINE])
    assert decided["aline.pdf"]["decision"] == "matched"
    assert decided["aline.pdf"]["student_number"] == ALINE.student_number


def test_student_id_wins_and_an_unknown_id_creates_nobody():
    decided = _decision(
        [
            _file("aline.pdf", "Name: Aline Mukamana\nStudent ID: KLI-STU-2022-0047\nCertificate of completion"),
            _file("missing.pdf", "Name: Patrick Mugisha\nStudent ID: NOT-ON-REGISTER"),
        ],
        [ALINE, JEAN_A],
    )
    assert decided["aline.pdf"]["decision"] == "matched"
    assert decided["missing.pdf"]["decision"] == "unmatched"


def test_duplicate_file_and_second_copy_of_the_same_type_are_held():
    first = b"same-bytes"
    files = [
        _file("completion.pdf", "Name: Aline Mukamana\nCertificate of completion", first),
        _file("degree.pdf", "Name: Aline Mukamana\nDegree", b"degree-bytes"),
        _file("copy.pdf", "Name: Aline Mukamana\nCertificate of completion", first),
        _file("again.pdf", "Name: Aline Mukamana\nCertificate of completion", b"another-completion"),
        _file("blank.pdf", "Certificate of completion"),
    ]
    decided = _decision(files, [ALINE])
    assert decided["completion.pdf"]["decision"] == "matched"
    assert decided["completion.pdf"]["document_type"] == "CRT"
    assert decided["degree.pdf"]["decision"] == "matched"
    assert decided["degree.pdf"]["document_type"] == "DEG"
    assert decided["copy.pdf"]["decision"] == "duplicate-file"
    assert decided["again.pdf"]["decision"] == "already-has-certificate"
    assert decided["blank.pdf"]["decision"] == "blank"


def test_typo_waits_for_a_person_and_filename_is_used_only_when_the_pdf_has_no_name():
    decided = _decision(
        [
            _file("typo.pdf", "Name: Aline Mukamna\nCertificate"),
            _file("Aline_Mukamana_certificate.pdf", "Awarded for completion"),
        ],
        [ALINE],
    )
    assert decided["typo.pdf"]["decision"] == "review"
    assert decided["Aline_Mukamana_certificate.pdf"]["decision"] == "matched"


def test_extract_pdf_text_reads_a_text_layer():
    content = _build_text_pdf("Name: Aline Mukamana")
    assert "Aline Mukamana" in extract_pdf_text(content)


def test_rows_use_the_register_and_reject_a_new_person_or_a_second_type():
    pdfs = {"aline.pdf": b"one", "other.pdf": b"two"}
    parsed, failed = rows_from_assignments(
        [
            {"filename": "aline.pdf", "student_number": ALINE.student_number, "document_type": "crt"},
            {"filename": "other.pdf", "student_number": "NEW-1", "document_type": "CRT"},
        ],
        pdfs,
        [ALINE],
        issue_year=2026,
    )
    assert len(parsed) == 1
    assert parsed[0]["holder_name"] == "Aline Mukamana"
    assert parsed[0]["holder_email"] == ALINE.email
    assert parsed[0]["document_type"] == "CRT"
    assert parsed[0]["student_number"] == ALINE.student_number
    assert "not on the register" in failed[0]["error"]

    _parsed, again = rows_from_assignments(
        [
            {"filename": "aline.pdf", "student_number": ALINE.student_number, "document_type": "CRT"},
            {"filename": "other.pdf", "student_number": ALINE.student_number, "document_type": "CRT"},
        ],
        pdfs,
        [ALINE],
    )
    assert len(_parsed) == 1
    assert "already has this type" in again[0]["error"]


def _build_text_pdf(text: str) -> bytes:
    safe = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 24 Tf 72 720 Td ({safe}) Tj ET\n".encode("latin-1")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"endstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    header = b"%PDF-1.4\n"
    body = b""
    offsets = []
    for number, obj in enumerate(objects, start=1):
        offsets.append(len(header) + len(body))
        body += f"{number} 0 obj\n".encode() + obj + b"\nendobj\n"
    xref_at = len(header) + len(body)
    xref = [f"xref\n0 {len(objects) + 1}\n", "0000000000 65535 f \n"]
    xref.extend(f"{offset:010d} 00000 n \n" for offset in offsets)
    trailer = (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n"
    )
    return header + body + "".join(xref).encode() + trailer.encode()


def _admin_actor():
    inst = SimpleNamespace(
        id=uuid4(),
        code="KLI",
        status=InstitutionStatus.approved,
        name="Test Institute",
        has_students=True,
        default_evidence_type="full_transcript",
        allow_public_pdf=True,
        terms_agreed_at=datetime.now(timezone.utc),
        official_email="admin@kli.test",
    )
    return SimpleNamespace(
        id=uuid4(),
        role=UserRole.institution_admin,
        institution_id=inst.id,
        institution=inst,
        email="admin@kli.test",
        must_change_password=False,
        password_changed_at=datetime.now(timezone.utc),
    )


def _zip_bytes(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return buf.getvalue()


def _pdf_bytes() -> bytes:
    return b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def test_match_endpoint_pairs_registered_students_without_writing(client, monkeypatch):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([MagicMock()])
    monkeypatch.setattr(document_endpoints, "load_people", lambda db, institution_id: [ALINE])
    monkeypatch.setattr(
        "app.services.certificate_batch_service.extract_pdf_texts",
        lambda contents: ["Name: Aline Mukamana\nStudent ID: KLI-STU-2022-0047\nCertificate of completion"] * len(contents),
    )

    response = client.post(
        "/api/v1/documents/bulk/match",
        files={"pdf_zip": ("certs.zip", _zip_bytes({"aline.pdf": _pdf_bytes()}), "application/zip")},
    )

    assert response.status_code == 200
    body = response.json()["data"]
    assert body["proposals"][0]["decision"] == "matched"
    assert body["proposals"][0]["student_email"] == ALINE.email
    assert body["students"][0]["student_number"] == ALINE.student_number


def test_register_matched_reuses_bulk_registration_without_creating_students(client, monkeypatch):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([MagicMock()])
    monkeypatch.setattr(document_endpoints, "load_people", lambda db, institution_id: [ALINE])
    captured: dict = {}

    def fake_register(**kwargs):
        captured.update(kwargs)
        return {
            "total": 1,
            "registered_count": 1,
            "failed_count": 0,
            "registered": [{
                "row": 1,
                "holder_name": "Aline Mukamana",
                "document_type": "CRT",
                "public_document_id": "KLI-CRT-2026-1301",
                "pdf_filename": "aline.pdf",
                "status": "active",
            }],
            "failed": [],
            "matched_students": 1,
            "new_students": 0,
        }

    monkeypatch.setattr(document_endpoints, "register_bulk_documents", fake_register)
    response = client.post(
        "/api/v1/documents/bulk/register-matched",
        data={
            "assignments": json.dumps([{
                "filename": "aline.pdf",
                "student_number": ALINE.student_number,
                "document_type": "CRT",
            }]),
            "terms_agreed": "true",
        },
        files={"pdf_zip": ("certs.zip", _zip_bytes({"aline.pdf": _pdf_bytes()}), "application/zip")},
    )

    assert response.status_code == 200
    assert captured["create_missing_students"] is False
    assert captured["dry_run"] is False
    assert captured["parsed_rows"][0]["holder_name"] == "Aline Mukamana"
    assert captured["parsed_rows"][0]["holder_email"] == ALINE.email
    assert captured["parsed_rows"][0]["pdf_key"] == "aline.pdf"


def test_register_matched_refuses_terms_and_unknown_students(client, monkeypatch):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([MagicMock()])
    monkeypatch.setattr(document_endpoints, "load_people", lambda db, institution_id: [ALINE])

    refused = client.post(
        "/api/v1/documents/bulk/register-matched",
        data={"assignments": "[]", "terms_agreed": "false"},
        files={"pdf_zip": ("certs.zip", _zip_bytes({"aline.pdf": _pdf_bytes()}), "application/zip")},
    )
    assert refused.status_code == 400

    unknown = client.post(
        "/api/v1/documents/bulk/register-matched",
        data={
            "assignments": json.dumps([{
                "filename": "aline.pdf",
                "student_number": "NOBODY",
                "document_type": "CRT",
            }]),
            "terms_agreed": "true",
        },
        files={"pdf_zip": ("certs.zip", _zip_bytes({"aline.pdf": _pdf_bytes()}), "application/zip")},
    )
    assert unknown.status_code == 200
    assert unknown.json()["data"]["registered_count"] == 0
    assert unknown.json()["data"]["new_students"] == 0
    assert "not on the register" in unknown.json()["data"]["failed"][0]["error"]


def test_match_endpoint_accepts_separate_pdfs(client, monkeypatch):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([MagicMock()])
    monkeypatch.setattr(document_endpoints, "load_people", lambda db, institution_id: [ALINE])
    monkeypatch.setattr(
        "app.services.certificate_batch_service.extract_pdf_texts",
        lambda contents: ["Name: Mukamana Aline\nCertificate of completion"] * len(contents),
    )

    response = client.post(
        "/api/v1/documents/bulk/match",
        files=[("pdf_files", ("Aline_certificate.pdf", _pdf_bytes(), "application/pdf"))],
    )

    assert response.status_code == 200
    proposal = response.json()["data"]["proposals"][0]
    assert proposal["decision"] == "matched"
    assert proposal["filename"] == "aline_certificate.pdf"
