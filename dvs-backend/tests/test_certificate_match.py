"""Certificate pairing: certain matches only, and no new students."""

import io
import json
import zipfile
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.api.v1.endpoints import documents as document_endpoints
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.services.certificate_batch_service import rows_from_assignments
from app.services.upload_validation import validate_pdf_content as real_validate_pdf_content
from app.services.certificate_match import (
    CertificateFile,
    RegisteredPerson,
    analyse_certificates,
    compare_names,
    extract_pdf_text,
)


def _person(number: str, name: str, email: str, department: str = "Technology") -> RegisteredPerson:
    return RegisteredPerson(number, name, email, department)


def _fake_db():
    """A stand-in database for tests that mock the services. It must be a generator, as FastAPI expects."""
    yield MagicMock()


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


def test_typo_waits_for_a_person_and_a_filename_only_suggests():
    decided = _decision(
        [
            _file("typo.pdf", "Name: Aline Mukamna\nCertificate"),
            _file("Aline_Mukamana_certificate.pdf", "Awarded for completion"),
        ],
        [ALINE],
    )
    assert decided["typo.pdf"]["decision"] == "review"
    # A name that comes only from the file name is never certain: a person confirms it.
    assert decided["Aline_Mukamana_certificate.pdf"]["decision"] == "review"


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
    """A small real PDF with text on it (a blank or unreadable file is treated differently)."""
    from reportlab.pdfgen import canvas

    out = io.BytesIO()
    pdf = canvas.Canvas(out)
    pdf.drawString(100, 700, "Certificate of completion")
    pdf.save()
    return out.getvalue()


def test_match_endpoint_pairs_registered_students_without_writing(client, monkeypatch):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = _fake_db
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
    app.dependency_overrides[document_endpoints.get_db] = _fake_db
    monkeypatch.setattr(document_endpoints, "load_people", lambda db, institution_id: [ALINE])
    monkeypatch.setattr("app.services.billing_service.assert_batch_fits_plan", lambda *a, **k: None)
    monkeypatch.setattr("app.services.trial_service.check_batch_fits", lambda *a, **k: None)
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
    app.dependency_overrides[document_endpoints.get_db] = _fake_db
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
    app.dependency_overrides[document_endpoints.get_db] = _fake_db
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


BOB = _person("KLI-STU-2024-0100", "Bob Habimana", "bob@example.test")


def test_one_file_can_go_to_several_people_only_when_asked_and_really_shared():
    pdfs = {"general.pdf": b"same"}
    people = [ALINE, BOB]
    both = [
        {"filename": "general.pdf", "student_number": ALINE.student_number, "document_type": "CRT", "shared": True},
        {"filename": "general.pdf", "student_number": BOB.student_number, "document_type": "CRT", "shared": True},
    ]
    parsed, failed = rows_from_assignments(both, pdfs, people, issue_year=2026)
    assert [row["holder_name"] for row in parsed] == ["Aline Mukamana", "Bob Habimana"]
    assert not failed
    assert all(row["shared_source"] for row in parsed)

    # Without the flag the same pair is still refused: sharing must be a deliberate choice.
    plain = [{key: value for key, value in item.items() if key != "shared"} for item in both]
    parsed, failed = rows_from_assignments(plain, pdfs, people)
    assert len(parsed) == 1 and parsed[0]["shared_source"] is False
    assert "Duplicate" in failed[0]["error"]

    # A "shared" flag on a file that goes to one person does not unlock anything.
    parsed, _ = rows_from_assignments(both[:1], pdfs, people)
    assert parsed[0]["shared_source"] is False


def test_shared_file_still_refuses_the_same_person_twice_and_other_identical_files():
    people = [ALINE, BOB]
    twice = [
        {"filename": "g.pdf", "student_number": ALINE.student_number, "document_type": "CRT", "shared": True},
        {"filename": "g.pdf", "student_number": ALINE.student_number, "document_type": "CRT", "shared": True},
    ]
    parsed, failed = rows_from_assignments(twice, {"g.pdf": b"x"}, people)
    assert len(parsed) == 1 and "already has this type" in failed[0]["error"]

    copy = [
        {"filename": "g.pdf", "student_number": ALINE.student_number, "document_type": "CRT", "shared": True},
        {"filename": "h.pdf", "student_number": BOB.student_number, "document_type": "CRT"},
    ]
    parsed, failed = rows_from_assignments(copy, {"g.pdf": b"x", "h.pdf": b"x"}, people)
    assert len(parsed) == 1 and "identical" in failed[0]["error"]


def test_stamp_preview_marks_a_simulation_and_refuses_bad_input(client):
    from pypdf import PdfReader, PdfWriter

    app.dependency_overrides[deps_module.get_current_user] = lambda: _admin_actor()
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    buffer = io.BytesIO()
    writer.write(buffer)

    ok = client.post(
        "/api/v1/documents/bulk/stamp-preview",
        data={"position": "top_left"},
        files={"pdf_file": ("a.pdf", buffer.getvalue(), "application/pdf")},
    )
    assert ok.status_code == 200
    assert ok.headers["content-type"] == "application/pdf"
    assert "STAMP PREVIEW" in (PdfReader(io.BytesIO(ok.content)).pages[0].extract_text() or "")

    bad_corner = client.post(
        "/api/v1/documents/bulk/stamp-preview",
        data={"position": "middle"},
        files={"pdf_file": ("a.pdf", buffer.getvalue(), "application/pdf")},
    )
    assert bad_corner.status_code == 400
    not_pdf = client.post(
        "/api/v1/documents/bulk/stamp-preview",
        data={"position": "top_left"},
        files={"pdf_file": ("a.pdf", b"not a pdf", "application/pdf")},
    )
    assert not_pdf.status_code in (400, 415, 422)


def test_custom_stamp_position_stays_inside_the_page_and_scales_with_it():
    from app.services.pdf_embed import normalize_position, stamp_box

    assert normalize_position("Top Left") == "top_left"
    assert normalize_position("custom:0.5,0.25") == "custom:0.5000,0.2500"
    for bad in ["custom:1.5,0", "custom:-1,0", "custom:a,b", "custom:0.5", "middle", "", None, "custom:0.12345,0"]:
        assert normalize_position(bad) is None

    for page in [(595.0, 842.0), (842.0, 595.0), (300.0, 300.0)]:
        for x, y in [(0, 0), (1, 1), (0, 1), (1, 0), (0.5, 0.5)]:
            bx, by, bw, bh = stamp_box(page[0], page[1], f"custom:{x},{y}")
            assert 0 < bx and bx + bw < page[0]
            assert 0 < by and by + bh < page[1]
    # custom 0,0 is the top-left corner and 1,1 the bottom-right, matching the named corners
    for custom, corner in [("custom:0,0", "top_left"), ("custom:1,1", "bottom_right"), ("custom:1,0", "top_right"), ("custom:0,1", "bottom_left")]:
        assert stamp_box(595.0, 842.0, custom) == pytest.approx(stamp_box(595.0, 842.0, corner))


def test_rows_normalise_the_stamp_position_and_refuse_an_invalid_one():
    pdfs = {"a.pdf": b"one", "b.pdf": b"two"}
    parsed, failed = rows_from_assignments(
        [
            {"filename": "a.pdf", "student_number": ALINE.student_number, "document_type": "CRT", "qr_position": "custom:0.2,0.9"},
            {"filename": "b.pdf", "student_number": BOB.student_number, "document_type": "CRT", "qr_position": "custom:9,9"},
        ],
        pdfs,
        [ALINE, BOB],
    )
    assert parsed[0]["qr_position"] == "custom:0.2000,0.9000"
    assert "not valid" in failed[0]["error"]


def test_a_blank_pdf_is_flagged_and_never_matched():
    blank = CertificateFile(filename="Aline_Mukamana.pdf", content=b"blank", text="", empty=True)
    decided = {row["filename"]: row for row in analyse_certificates([blank], [ALINE])}
    assert decided["Aline_Mukamana.pdf"]["decision"] == "empty-file"
    assert decided["Aline_Mukamana.pdf"]["student_number"] is None


def test_a_file_name_alone_never_gives_a_certain_match():
    named_only = _file("KLI-STU-2022-0047_Aline_Mukamana.pdf", "Awarded for completion")
    decided = _decision([named_only], [ALINE])["KLI-STU-2022-0047_Aline_Mukamana.pdf"]
    assert decided["decision"] == "review"
    assert decided["alternatives"][0]["student_number"] == ALINE.student_number
    assert "file name" in decided["reason"]

    # The same person named inside the document is still matched automatically.
    inside = _file("scan001.pdf", "Student name: Aline Mukamana\nStudent ID: KLI-STU-2022-0047")
    assert _decision([inside], [ALINE])["scan001.pdf"]["decision"] == "matched"


def _locked_pdf() -> bytes:
    from pypdf import PdfReader, PdfWriter

    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(_pdf_bytes())))
    writer.encrypt("secret")
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def test_one_password_protected_file_is_named_and_the_others_still_match(client, monkeypatch):
    # The suite stubs PDF validation everywhere; this test needs the real one.
    monkeypatch.setattr("app.services.upload_validation.validate_pdf_content", real_validate_pdf_content)
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = _fake_db
    monkeypatch.setattr(document_endpoints, "load_people", lambda db, institution_id: [ALINE])
    monkeypatch.setattr(
        "app.services.certificate_batch_service.extract_pdf_texts",
        lambda contents: ["Name: Aline Mukamana\nStudent ID: KLI-STU-2022-0047"] * len(contents),
    )

    response = client.post(
        "/api/v1/documents/bulk/match",
        files=[
            ("pdf_files", ("good.pdf", _pdf_bytes(), "application/pdf")),
            ("pdf_files", ("broken.pdf", _locked_pdf(), "application/pdf")),
        ],
    )

    assert response.status_code == 200
    rows = {row["filename"]: row for row in response.json()["data"]["proposals"]}
    assert rows["good.pdf"]["decision"] == "matched"
    assert rows["broken.pdf"]["decision"] == "unreadable"
    assert rows["broken.pdf"]["student_number"] is None
    assert "could not be read" in rows["broken.pdf"]["reason"]


def test_register_matched_refuses_a_batch_that_does_not_fit_before_registering_anything(client, monkeypatch):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = _fake_db
    monkeypatch.setattr(document_endpoints, "load_people", lambda db, institution_id: [ALINE])
    asked: dict = {}

    def too_many(institution, count):
        asked["count"] = count
        raise HTTPException(status_code=403, detail={"code": "BATCH_EXCEEDS_QUOTA", "message": "This batch has 1 documents but your trial has 0 left."})

    monkeypatch.setattr("app.services.trial_service.check_batch_fits", too_many)
    registered: list = []
    monkeypatch.setattr(document_endpoints, "register_bulk_documents", lambda **kwargs: registered.append(kwargs))

    response = client.post(
        "/api/v1/documents/bulk/register-matched",
        data={
            "assignments": json.dumps([{"filename": "aline.pdf", "student_number": ALINE.student_number, "document_type": "CRT"}]),
            "terms_agreed": "true",
        },
        files={"pdf_zip": ("certs.zip", _zip_bytes({"aline.pdf": _pdf_bytes()}), "application/zip")},
    )

    assert response.status_code == 403
    assert asked["count"] == 1
    assert registered == []  # nothing was issued


def test_a_batch_validity_end_date_is_read_checked_and_carried_to_every_row():
    from datetime import datetime, timedelta, timezone

    from app.services.certificate_batch_service import parse_validity

    soon = (datetime.now(timezone.utc) + timedelta(days=400)).isoformat()
    parsed, ok = parse_validity(soon)
    assert ok and parsed is not None and parsed.tzinfo is None
    assert parse_validity(None) == (None, True) and parse_validity("") == (None, True)
    for bad in ["tomorrow", (datetime.now(timezone.utc) - timedelta(days=1)).isoformat(),
                (datetime.now(timezone.utc) + timedelta(days=366 * 80)).isoformat()]:
        assert parse_validity(bad) == (None, False)

    pdfs = {"a.pdf": b"one", "b.pdf": b"two"}
    parsed_rows, failed = rows_from_assignments(
        [
            {"filename": "a.pdf", "student_number": ALINE.student_number, "document_type": "CRT", "expires_at": soon},
            {"filename": "b.pdf", "student_number": BOB.student_number, "document_type": "CRT", "expires_at": "yesterday"},
        ],
        pdfs,
        [ALINE, BOB],
    )
    assert parsed_rows[0]["expires_at"] is not None
    assert "validity" in failed[0]["error"]


def test_failures_say_which_file_and_which_person_they_were_about():
    parsed, failed = rows_from_assignments(
        [{"filename": "a.pdf", "student_number": "NOT-THERE", "document_type": "CRT"}], {"a.pdf": b"x"}, [ALINE],
    )
    assert not parsed
    assert failed[0]["filename"] == "a.pdf" and failed[0]["student_number"] == "NOT-THERE"


def test_a_file_already_registered_is_named_while_matching_not_after_generate():
    from app.services.certificate_batch_service import propose_matches
    import hashlib

    content = _pdf_bytes()
    digest = hashlib.sha256(content).hexdigest()
    rows = propose_matches({"aline.pdf": content}, [ALINE], {digest: "AUCA-CRT-2026-ABC"})
    assert rows[0]["decision"] == "already-registered"
    assert rows[0]["existing_document_id"] == "AUCA-CRT-2026-ABC"
    assert rows[0]["student_number"] is None
    assert "already registered as AUCA-CRT-2026-ABC" in rows[0]["reason"]
