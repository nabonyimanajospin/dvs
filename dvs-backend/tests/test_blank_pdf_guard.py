"""A PDF with nothing on its pages must never become a credential, and must never verify."""
import io

import pytest
from fastapi import HTTPException
from pypdf import PdfWriter
from reportlab.pdfgen import canvas

from app.services.upload_validation import pdf_is_blank, require_visible_content


def _blank(pages: int = 10) -> bytes:
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=595, height=842)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _with_text() -> bytes:
    out = io.BytesIO()
    pdf = canvas.Canvas(out)
    pdf.drawString(100, 700, "Certificate of completion")
    pdf.save()
    return out.getvalue()


def _with_shape_only() -> bytes:
    out = io.BytesIO()
    pdf = canvas.Canvas(out)
    pdf.rect(100, 100, 200, 100, fill=1)
    pdf.save()
    return out.getvalue()


def _empty_canvas_pages() -> bytes:
    out = io.BytesIO()
    pdf = canvas.Canvas(out)
    for _ in range(10):
        pdf.showPage()
    pdf.save()
    return out.getvalue()


def _text_on_last_page_only() -> bytes:
    out = io.BytesIO()
    pdf = canvas.Canvas(out)
    for _ in range(9):
        pdf.showPage()
    pdf.drawString(100, 700, "Page ten has the content")
    pdf.save()
    return out.getvalue()


@pytest.mark.parametrize("make", [_blank, _empty_canvas_pages])
def test_a_ten_page_blank_pdf_is_blank_and_refused(make):
    content = make()
    assert pdf_is_blank(content) is True
    with pytest.raises(HTTPException) as refused:
        require_visible_content(content)
    assert refused.value.status_code == 422
    assert "blank" in refused.value.detail.lower()


@pytest.mark.parametrize("make", [_with_text, _with_shape_only, _text_on_last_page_only])
def test_a_pdf_that_shows_anything_is_accepted(make):
    content = make()
    assert pdf_is_blank(content) is False
    require_visible_content(content)


def test_a_file_that_cannot_be_read_is_not_called_blank():
    # Corrupt files are refused by validate_pdf_content; this check answers one question only.
    assert pdf_is_blank(b"%PDF-1.4 not really a pdf") is False
    require_visible_content(b"%PDF-1.4 not really a pdf")


def test_uploading_a_blank_pdf_to_verify_is_never_verified(monkeypatch):
    """Whatever is in the registry, an unregistered blank sheet is NOT_FOUND and says why."""
    from unittest.mock import MagicMock

    from fastapi.testclient import TestClient

    from app.api.v1.endpoints import verification as verification_endpoints
    from app.main import app

    db = MagicMock()
    query = MagicMock()
    query.filter.return_value = query
    query.first.return_value = None  # no registered document matches
    db.query.return_value = query

    def _gen():
        yield db

    app.dependency_overrides[verification_endpoints.get_db] = _gen
    try:
        with TestClient(app) as client:
            response = client.post(
                "/api/v1/verification/verify-file",
                files={"file": ("blank.pdf", _blank(10), "application/pdf")},
            )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["status"] == "NOT_FOUND"
    assert "blank" in data["reason"].lower()


def test_a_document_with_words_but_no_ddvs_stamp_is_not_found(monkeypatch):
    """Real-looking text, no DDVS ID, no QR from this registry: never verified, and the reason says so."""
    from unittest.mock import MagicMock

    from fastapi.testclient import TestClient

    from app.api.v1.endpoints import verification as verification_endpoints
    from app.main import app

    db = MagicMock()
    query = MagicMock()
    query.filter.return_value = query
    query.first.return_value = None
    db.query.return_value = query

    def _gen():
        yield db

    app.dependency_overrides[verification_endpoints.get_db] = _gen
    try:
        with TestClient(app) as client:
            response = client.post(
                "/api/v1/verification/verify-file",
                files={"file": ("degree.pdf", _with_text(), "application/pdf")},
            )
    finally:
        app.dependency_overrides.clear()

    data = response.json()["data"]
    assert data["status"] == "NOT_FOUND"
    assert "blank" not in data["reason"].lower()
    assert "no ddvs stamp" in data["reason"].lower() or "no matching registered document" in data["reason"].lower()


def test_confirming_the_name_on_a_paper_answers_yes_or_no_and_never_the_name(monkeypatch):
    from types import SimpleNamespace
    from unittest.mock import MagicMock

    from fastapi.testclient import TestClient

    from app.api.v1.endpoints import verification as verification_endpoints
    from app.main import app

    holder = SimpleNamespace(holder_name="Aline Mukamana")
    state = {"row": holder}
    db = MagicMock()
    query = MagicMock()
    query.filter.return_value = query
    query.first.side_effect = lambda: state["row"]
    db.query.return_value = query

    def _gen():
        yield db

    monkeypatch.setattr(verification_endpoints._confirm_holder_limiter, "allow_request", lambda key: True)
    app.dependency_overrides[verification_endpoints.get_db] = _gen
    try:
        with TestClient(app) as client:
            def ask(name):
                return client.post("/api/v1/verification/KLI-CRT-2026-0001/confirm-holder", json={"name": name})

            same = ask("mukamana ALINE")  # another order and capitals: the same person
            assert same.json()["data"] == {"matches": True}
            assert "Aline" not in same.text and "Mukamana" not in same.text.replace("mukamana ALINE", "")
            assert ask("Aline Uwase").json()["data"] == {"matches": False}
            assert ask("Aline").json()["data"] == {"matches": False}  # a shorter name is not the same person

            state["row"] = None  # unknown or unfinished document: the same plain "no"
            assert ask("Aline Mukamana").json()["data"] == {"matches": False}
    finally:
        app.dependency_overrides.clear()


def test_the_grade_on_a_paper_is_checked_only_once_the_name_matches(monkeypatch):
    from types import SimpleNamespace
    from unittest.mock import MagicMock

    from fastapi.testclient import TestClient

    from app.api.v1.endpoints import verification as verification_endpoints
    from app.main import app

    state = {"row": SimpleNamespace(holder_name="Aline Mukamana", grade_class="Second Class Upper")}
    db = MagicMock()
    query = MagicMock()
    query.filter.return_value = query
    query.first.side_effect = lambda: state["row"]
    db.query.return_value = query

    def _gen():
        yield db

    monkeypatch.setattr(verification_endpoints._confirm_holder_limiter, "allow_request", lambda key: True)
    app.dependency_overrides[verification_endpoints.get_db] = _gen
    try:
        with TestClient(app) as client:
            def ask(name, grade):
                response = client.post(
                    "/api/v1/verification/KLI-CRT-2026-0001/confirm-holder", json={"name": name, "grade": grade}
                )
                assert "Second Class Upper" not in response.text
                return response.json()["data"]

            assert ask("Aline Mukamana", "second  class UPPER") == {"matches": True, "grade_matches": True}
            assert ask("Aline Mukamana", "First Class") == {"matches": True, "grade_matches": False}
            # A wrong name gets no answer about the grade, even a right one.
            assert ask("Someone Else", "Second Class Upper") == {"matches": False, "grade_matches": None}
            assert ask("Aline Mukamana", "  ") == {"matches": True}  # an empty grade was not asked

            state["row"] = SimpleNamespace(holder_name="Aline Mukamana", grade_class=None)
            assert ask("Aline Mukamana", "Distinction") == {"matches": True, "grade_matches": None}
    finally:
        app.dependency_overrides.clear()


def _stamped(text: str, document_id: str = "KLI-CRT-2026-001204") -> bytes:
    """A certificate with the given words, stamped the way DDVS stamps it (QR, ID, watermark)."""
    from app.services.pdf_embed import embed_qr_in_pdf
    from app.services.qr import generate_qr_bytes

    out = io.BytesIO()
    pdf = canvas.Canvas(out)
    pdf.drawString(100, 700, text)
    pdf.save()
    return embed_qr_in_pdf(out.getvalue(), generate_qr_bytes(f"https://ddvs.test/verify/{document_id}"), document_id)


def test_a_fake_certificate_carrying_a_real_qr_and_id_is_caught_by_its_bytes(monkeypatch):
    """The forger copies the real stamp (QR + ID) onto their own page. The bytes differ, so it can never verify."""
    import hashlib
    from unittest.mock import MagicMock

    from fastapi.testclient import TestClient

    from app.api.v1.endpoints import verification as verification_endpoints
    from app.main import app

    genuine = _stamped("Certificate of completion awarded to Aline Mukamana")
    fake = _stamped("Certificate of completion awarded to Someone Else")  # same QR and ID, different page
    nudged = genuine + b"\n%edited"                                         # the genuine file with one thing changed
    assert hashlib.sha256(genuine).hexdigest() != hashlib.sha256(fake).hexdigest()
    assert hashlib.sha256(genuine).hexdigest() != hashlib.sha256(nudged).hexdigest()

    def check(upload: bytes, lookups: list):
        db = MagicMock()
        query = MagicMock()
        query.filter.return_value = query
        query.first.side_effect = lookups
        db.query.return_value = query

        def _gen():
            yield db

        app.dependency_overrides[verification_endpoints.get_db] = _gen
        monkeypatch.setattr(verification_endpoints, "verify_document_and_log", lambda **kwargs: {"status": "VERIFIED", "public_document_id": kwargs["public_document_id"]})
        try:
            with TestClient(app) as client:
                response = client.post("/api/v1/verification/verify-file", files={"file": ("a.pdf", upload, "application/pdf")})
        finally:
            app.dependency_overrides.clear()
        return response.json()["data"]

    registered = type("Row", (), {"public_document_id": "KLI-CRT-2026-001204"})()
    # The registry holds the genuine file's hash: only the genuine bytes find it.
    assert check(genuine, [registered])["status"] == "VERIFIED"
    # The fake finds no matching hash, but its text carries a registered ID: named as TAMPERED, never verified.
    caught = check(fake, [None, None, ("exists",)])
    assert caught["status"] == "TAMPERED" and caught["public_document_id"] == "KLI-CRT-2026-001204"
    assert "do not match" in caught["reason"] or "does not match" in caught["reason"] or "not match" in caught["reason"]
    # A tiny change to the genuine file is caught the same way.
    assert check(nudged, [None, None, ("exists",)])["status"] == "TAMPERED"
