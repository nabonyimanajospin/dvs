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


# ── where the stamp goes, and the simulated preview ─────────────────────────────

from app.services.pdf_embed import POSITIONS, render_stamp_preview, stamp_box


@pytest.mark.parametrize("page", [(612, 792), (842, 595), (595, 842)])
def test_stamp_stays_inside_the_printable_area_in_every_corner(page):
    width, height = page
    margin = 0.5 * 28.3465  # half a centimetre, in points
    for position in POSITIONS:
        x, y, w, h = stamp_box(width, height, position)
        assert x >= margin - 0.01 and y >= margin - 0.01, position
        assert x + w <= width - margin + 0.01 and y + h <= height - margin + 0.01, position


def test_each_position_is_a_different_corner():
    boxes = {position: stamp_box(842, 595, position)[:2] for position in POSITIONS}
    assert len(set(boxes.values())) == 4
    assert boxes["top_left"][0] < boxes["top_right"][0]
    assert boxes["top_left"][1] > boxes["bottom_left"][1]


def test_an_unknown_position_falls_back_to_bottom_right():
    assert stamp_box(612, 792, "middle") == stamp_box(612, 792, "bottom_right")


def test_the_preview_is_a_valid_one_page_pdf_marked_as_a_simulation():
    pdf_bytes = _make_sample_pdf()
    preview = render_stamp_preview(pdf_bytes, generate_qr_bytes("PREVIEW"), "top_left")
    reader = pypdf.PdfReader(io.BytesIO(preview))
    assert len(reader.pages) == 1
    text = reader.pages[0].extract_text()
    assert "SIMULATION" in text and "STAMP PREVIEW" in text
    assert "DVS VERIFIED" not in text  # it must never look like a real stamp


def test_the_real_stamp_is_in_the_corner_that_was_asked_for():
    pdf_bytes = _make_sample_pdf()
    qr = generate_qr_bytes("https://example.com/verify/DOC-9")
    for position in POSITIONS:
        stamped = embed_qr_in_pdf(pdf_bytes, qr, "DOC-9", position=position)
        positions = []

        def visitor(text, cm, tm, font_dict, font_size, found=positions):
            if text.strip() == "DOC-9":
                found.append((tm[4], tm[5]))

        pypdf.PdfReader(io.BytesIO(stamped)).pages[0].extract_text(visitor_text=visitor)
        assert positions, position
        x, y = positions[0]
        assert (x < 306) == position.endswith("left"), position   # page is 612 wide
        assert (y > 396) == position.startswith("top"), position   # page is 792 tall
