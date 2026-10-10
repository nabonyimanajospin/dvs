import io
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pypdf
import pytest

from app.models.document_template import DocumentTemplate
from app.models.user import User
from app.services.template_generation_service import generate_single_document


@pytest.fixture
def blank_pdf_bytes():
    from reportlab.pdfgen import canvas
    packet = io.BytesIO()
    c = canvas.Canvas(packet)
    c.drawString(10, 10, "Blank Background")
    c.save()
    packet.seek(0)
    return packet.read()


def test_generate_single_document_overlay(db, blank_pdf_bytes):
    actor = User(id=uuid4(), email="admin@test.com", institution_id=uuid4())
    template = DocumentTemplate(
        id=uuid4(),
        institution_id=actor.institution_id,
        name="Test Template",
        template_file_url="fake-url.pdf",
        fields=[
            {"name": "holder_name", "x": 100, "y": 100, "font": "Helvetica", "size": 14, "max_width": 200, "align": "center"},
            {"name": "score", "x": 300, "y": 100, "font": "Helvetica", "size": 12, "max_width": 50, "align": "right"}
        ]
    )

    row_data = {
        "holder_name": "John Doe",
        "score": "95%",
        "document_type": "DEG",
        "qr_position": "bottom_right"
    }

    with patch("app.services.template_generation_service.create_document_record") as mock_create:
        mock_doc = MagicMock()
        mock_doc.public_document_id = "TEST-DOC-ID"
        mock_create.return_value = mock_doc

        pub_id, success, err = generate_single_document(db, actor, template, row_data, blank_pdf_bytes)

        assert success is True
        assert pub_id == "TEST-DOC-ID"
        assert err == ""

        mock_create.assert_called_once()
        kwargs = mock_create.call_args.kwargs
        assert kwargs["holder_name"] == "John Doe"
        assert kwargs["document_type"] == "DEG"
        assert kwargs["document_metadata"]["qr_position"] == "bottom_right"
        assert kwargs["document_metadata"]["created_via"] == "bulk_template"

        uploaded_file = kwargs["source_file"]
        pdf_content = uploaded_file.read()

        reader = pypdf.PdfReader(io.BytesIO(pdf_content))
        assert len(reader.pages) == 1
        page_text = reader.pages[0].extract_text()
        assert "John Doe" in page_text
        assert "95%" in page_text


def test_generate_single_document_rejects_invalid_document_type(db, blank_pdf_bytes):
    actor = User(id=uuid4(), email="admin@test.com", institution_id=uuid4())
    template = DocumentTemplate(
        id=uuid4(),
        institution_id=actor.institution_id,
        name="Degree Certificate Template",
        template_file_url="fake-url.pdf",
        fields=[{"name": "holder_name", "x": 100, "y": 100, "font": "Helvetica", "size": 14, "max_width": 200, "align": "center"}],
    )
    with patch("app.services.template_generation_service.create_document_record") as mock_create:
        pub_id, success, err = generate_single_document(
            db,
            actor,
            template,
            {"holder_name": "John Doe", "document_type": "Degree Certificate Template", "qr_position": "bottom_right"},
            blank_pdf_bytes,
        )
        assert success is False
        assert pub_id == ""
        assert err
        mock_create.assert_not_called()


def test_generate_single_document_rejects_missing_document_type(db, blank_pdf_bytes):
    actor = User(id=uuid4(), email="admin@test.com", institution_id=uuid4())
    template = DocumentTemplate(
        id=uuid4(),
        institution_id=actor.institution_id,
        name="DEG",
        template_file_url="fake-url.pdf",
        fields=[{"name": "holder_name", "x": 100, "y": 100, "font": "Helvetica", "size": 14, "max_width": 200, "align": "center"}],
    )
    with patch("app.services.template_generation_service.create_document_record") as mock_create:
        _pub_id, success, _err = generate_single_document(
            db,
            actor,
            template,
            {"holder_name": "John Doe", "qr_position": "bottom_right"},
            blank_pdf_bytes,
        )
        assert success is False
        mock_create.assert_not_called()


def test_process_template_bulk_job_opens_own_session_not_request_db(monkeypatch):
    from app.services import template_generation_service as tgs

    closed = {"n": 0}
    job = SimpleNamespace(
        status="processing",
        success_count=0,
        failed_count=0,
        error=None,
        finished_at=None,
        institution_id=uuid4(),
    )

    class OwnSession:
        def query(self, model, *_a, **_k):
            q = MagicMock()
            if getattr(model, "__name__", "") == "TemplateGenerationJob":
                q.filter.return_value.first.return_value = job
            else:
                q.options.return_value.filter.return_value.first.return_value = None
                q.filter.return_value.first.return_value = None
            return q

        def commit(self):
            pass

        def close(self):
            closed["n"] += 1

        def rollback(self):
            pass

    monkeypatch.setattr(tgs, "SessionLocal", OwnSession)
    tgs.process_template_bulk_job(uuid4(), uuid4(), "holder_name,document_type\nA,DEG\n", uuid4())
    assert closed["n"] == 1
    assert job.status == "failed"


def test_template_file_type_comes_from_bytes_not_the_filename():
    from fastapi import HTTPException
    from app.services.template_service import template_extension_from_content

    assert template_extension_from_content(b"\x89PNG\r\n\x1a\nnot-really-used") == ".png"
    assert template_extension_from_content(b"\xff\xd8\xffnot-really-used") == ".jpg"
    with pytest.raises(HTTPException) as exc:
        template_extension_from_content(b"This is a text file renamed to look like a pdf")
    assert exc.value.status_code == 400
