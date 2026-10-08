import io
import pypdf
import pytest
from fastapi import HTTPException

from app.services.pdf_embed import embed_qr_in_pdf
from app.services.qr import generate_qr_bytes
from app.services.evidence_metadata import validate_metadata


def _make_sample_pdf() -> bytes:
    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=612, height=792)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_qr_embed_all_four_corners():
    pdf_bytes = _make_sample_pdf()
    qr_bytes = generate_qr_bytes("https://example.com/verify/DOC-123")

    corners = ["bottom_right", "bottom_left", "top_left", "top_right"]
    for corner in corners:
        stamped = embed_qr_in_pdf(pdf_bytes, qr_bytes, "DOC-123", position=corner)
        assert stamped is not None
        assert len(stamped) > len(pdf_bytes)
        reader = pypdf.PdfReader(io.BytesIO(stamped))
        assert len(reader.pages) == 1


def test_qr_embed_fallback_on_unknown():
    pdf_bytes = _make_sample_pdf()
    qr_bytes = generate_qr_bytes("https://example.com/verify/DOC-123")
    # Unknown position defaults gracefully to bottom_right
    stamped = embed_qr_in_pdf(pdf_bytes, qr_bytes, "DOC-123", position="middle_center")
    assert stamped is not None
    assert len(stamped) > 0


def test_metadata_validation_qr_position():
    # Valid positions pass
    for pos in ["bottom_right", "bottom_left", "top_left", "top_right"]:
        meta = validate_metadata("none", {"qr_position": pos})
        assert meta["qr_position"] == pos

    # Invalid position raises 422
    with pytest.raises(HTTPException) as exc_info:
        validate_metadata("none", {"qr_position": "invalid_pos"})
    assert exc_info.value.status_code == 422
    assert "Invalid qr_position" in exc_info.value.detail


def test_metadata_allows_template_created_via():
    meta = validate_metadata("full_transcript", {"created_via": "bulk_template", "qr_position": "bottom_right"})
    assert meta["created_via"] == "bulk_template"

    with pytest.raises(HTTPException) as exc_info:
        validate_metadata("full_transcript", {"created_via": "forged"})
    assert exc_info.value.status_code == 422
