import io
import pytest
from unittest.mock import MagicMock, patch
from uuid import uuid4
import pypdf

from app.services.template_generation_service import generate_single_document
from app.models.document_template import DocumentTemplate
from app.models.user import User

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
    # Setup mock user and template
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
        "qr_position": "bottom_right"
    }

    # Patch create_document_record so it doesn't need DB dependencies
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
        assert kwargs["document_metadata"]["qr_position"] == "bottom_right"
        assert kwargs["document_metadata"]["created_via"] == "bulk_template"
        
        # Verify the overlay PDF is passed correctly as mock_file
        uploaded_file = kwargs["source_file"]
        pdf_content = uploaded_file.read()
        
        # Check if the output is a valid PDF
        reader = pypdf.PdfReader(io.BytesIO(pdf_content))
        assert len(reader.pages) == 1
        page_text = reader.pages[0].extract_text()
        assert "John Doe" in page_text
        assert "95%" in page_text
