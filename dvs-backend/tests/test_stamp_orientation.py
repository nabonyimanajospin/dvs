"""The QR stamp goes in the corner the reader SEES, whatever way the PDF page is stored.

Landscape certificates and scans are often stored sideways with a "rotate" flag, and some pages start away
from (0, 0) or are cropped. The stamp used to be drawn in the stored orientation, so on a "rotate 90" page
"bottom right" ended up at the bottom LEFT. These tests pin the mapping that fixed it; the same mapping was also
checked by drawing 36 real stamped PDFs with a PDF renderer and finding the stamp in the right corner every time.
"""
import io

import pypdf
import pytest
from pypdf.generic import RectangleObject

from app.services.pdf_embed import _visible_to_page_matrix, embed_qr_in_pdf, stamp_box
from app.services.qr import generate_qr_bytes


def _apply(matrix, x, y):
    a, b, c, d, e, f = matrix
    return a * x + c * y + e, b * x + d * y + f


def _stored_to_visible(rotation, left, bottom, width, height, x, y):
    """Independent rule from the PDF specification: pages rotate clockwise by /Rotate when shown."""
    x, y = x - left, y - bottom
    if rotation == 90:
        return y, width - x
    if rotation == 180:
        return width - x, height - y
    if rotation == 270:
        return height - y, x
    return x, y


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
@pytest.mark.parametrize("origin", [(0.0, 0.0), (50.0, 40.0)])
def test_visible_point_lands_where_it_is_shown(rotation, origin):
    left, bottom = origin
    width, height = 595.0, 842.0  # as stored
    matrix = _visible_to_page_matrix(rotation, left, bottom, width, height)
    for vx, vy in [(0.0, 0.0), (10.0, 300.0), (200.0, 5.0), (333.0, 444.0)]:
        stored = _apply(matrix, vx, vy)
        assert _stored_to_visible(rotation, left, bottom, width, height, *stored) == pytest.approx((vx, vy))


def _page(width, height, rotate=0, origin=(0, 0), crop_inset=0):
    writer = pypdf.PdfWriter()
    page = writer.add_blank_page(width=width, height=height)
    x0, y0 = origin
    if origin != (0, 0):
        page.mediabox = RectangleObject([x0, y0, x0 + width, y0 + height])
    if crop_inset:
        page.cropbox = RectangleObject([x0 + crop_inset, y0 + crop_inset, x0 + width - crop_inset, y0 + height - crop_inset])
    if rotate:
        page.rotate(rotate)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


@pytest.mark.parametrize("rotate", [0, 90, 180, 270])
@pytest.mark.parametrize("origin,crop", [((0, 0), 0), ((50, 40), 0), ((30, 20), 25)])
def test_stamping_keeps_the_page_setup_and_adds_the_stamp(rotate, origin, crop):
    source = _page(595, 842, rotate=rotate, origin=origin, crop_inset=crop)
    qr = generate_qr_bytes("https://example.test/verify/DOC-1")
    for corner in ("bottom_right", "bottom_left", "top_left", "top_right"):
        stamped = embed_qr_in_pdf(source, qr, "DOC-1", position=corner)
        before = pypdf.PdfReader(io.BytesIO(source)).pages[0]
        after = pypdf.PdfReader(io.BytesIO(stamped)).pages[0]
        assert len(pypdf.PdfReader(io.BytesIO(stamped)).pages) == 1
        assert int(after.rotation or 0) == int(before.rotation or 0)
        assert [float(v) for v in after.cropbox] == pytest.approx([float(v) for v in before.cropbox])
        assert len(stamped) > len(source)


@pytest.mark.parametrize("rotation", [90, 180, 270])
def test_bottom_right_is_the_visible_bottom_right_corner(rotation):
    """End to end on the geometry: the stamp box, mapped to the stored page and back, is in the reader's corner."""
    stored_w, stored_h = 595.0, 842.0
    sideways = rotation in (90, 270)
    visible_w, visible_h = (stored_h, stored_w) if sideways else (stored_w, stored_h)
    box_x, box_y, box_w, box_h = stamp_box(visible_w, visible_h, "bottom_right")
    matrix = _visible_to_page_matrix(rotation, 0.0, 0.0, stored_w, stored_h)
    centre = _apply(matrix, box_x + box_w / 2, box_y + box_h / 2)
    seen_x, seen_y = _stored_to_visible(rotation, 0.0, 0.0, stored_w, stored_h, *centre)
    assert seen_x > visible_w / 2 and seen_y < visible_h / 2  # right half, bottom half (origin bottom-left)
