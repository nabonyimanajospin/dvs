import io
import re

from pypdf import PdfReader, PdfWriter, Transformation
from reportlab.lib.units import cm
from reportlab.pdfgen import canvas

POSITIONS = ("bottom_right", "bottom_left", "top_left", "top_right")

# Free placement is written "custom:X,Y". X and Y run from 0 to 1 across the space the stamp can
# move in on the page (0,0 is the top-left corner, 1,1 the bottom-right), so the same value puts the
# stamp in the same relative place on a page of any size and always keeps it inside the print margin.
_CUSTOM_POSITION = re.compile(r"^custom:(\d(?:\.\d{1,4})?),(\d(?:\.\d{1,4})?)$")


def _custom_fractions(position: str) -> tuple[float, float] | None:
    match = _CUSTOM_POSITION.match((position or "").strip().lower())
    if not match:
        return None
    x, y = float(match.group(1)), float(match.group(2))
    if not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0):
        return None
    return x, y


def normalize_position(position: str | None) -> str | None:
    """The canonical spelling of a valid stamp position (a corner or custom:X,Y), else None."""
    value = (position or "").strip().lower().replace(" ", "_")
    if value in POSITIONS:
        return value
    fractions = _custom_fractions(value)
    if fractions is None:
        return None
    return f"custom:{fractions[0]:.4f},{fractions[1]:.4f}"

_QR_SIZE = 3.2 * cm
_PADDING = 0.15 * cm
_LABEL_H = 0.35 * cm
_ID_H = 0.3 * cm
_BOX_W = _QR_SIZE + _PADDING * 2
_BOX_H = _QR_SIZE + _PADDING * 2 + _LABEL_H + _ID_H
# Most office printers cannot print the last few millimetres of a sheet, so the stamp keeps
# a small gap from the edge. A stamp flush with the edge could be cut off on paper.
_PRINT_MARGIN = 0.5 * cm


def stamp_box(page_width: float, page_height: float, position: str) -> tuple[float, float, float, float]:
    """Where the stamp goes on a page: (x, y, width, height) in PDF points, origin bottom-left.

    The real stamp and the preview both use this, so the preview is exactly where the stamp will be.
    """
    pos = (position or "bottom_right").strip().lower()
    custom = _custom_fractions(pos)
    if custom is not None:
        span_x = max(page_width - _BOX_W - 2 * _PRINT_MARGIN, 0.0)
        span_y = max(page_height - _BOX_H - 2 * _PRINT_MARGIN, 0.0)
        # Y counts from the top of the page, PDF coordinates count from the bottom.
        return _PRINT_MARGIN + custom[0] * span_x, _PRINT_MARGIN + (1.0 - custom[1]) * span_y, _BOX_W, _BOX_H
    left = _PRINT_MARGIN
    right = page_width - _BOX_W - _PRINT_MARGIN
    bottom = _PRINT_MARGIN
    top = page_height - _BOX_H - _PRINT_MARGIN
    if pos == "bottom_left":
        x, y = left, bottom
    elif pos == "top_left":
        x, y = left, top
    elif pos == "top_right":
        x, y = right, top
    else:  # anything unknown falls back to bottom_right
        x, y = right, bottom
    return x, y, _BOX_W, _BOX_H


def _visible_to_page_matrix(rotation: int, left: float, bottom: float, width: float, height: float) -> tuple[float, float, float, float, float, float]:
    """Maps the page as a person sees it (upright, origin bottom-left) onto the page's stored coordinates.

    A PDF page can be stored sideways with a "rotate" flag (landscape certificates and scans often are) and
    can start away from (0, 0) or be cropped. The stamp is drawn on the visible page, so "bottom right"
    is the corner the reader sees, whatever way the page is stored.
    """
    if rotation == 90:
        return 0.0, 1.0, -1.0, 0.0, left + width, bottom
    if rotation == 180:
        return -1.0, 0.0, 0.0, -1.0, left + width, bottom + height
    if rotation == 270:
        return 0.0, -1.0, 1.0, 0.0, left, bottom + height
    return 1.0, 0.0, 0.0, 1.0, left, bottom


def _merge_overlay(pdf_bytes: bytes, draw) -> bytes:
    """Draw on a transparent sheet the size of the VISIBLE first page and merge it onto that page."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    writer = PdfWriter()

    first_page = reader.pages[0]
    # The visible area is the crop box (the media box when there is none), turned by the page's rotation.
    box = first_page.cropbox
    left, bottom = float(box.left), float(box.bottom)
    stored_width, stored_height = float(box.width), float(box.height)
    rotation = int(first_page.rotation or 0) % 360
    if rotation % 90:
        rotation = 0
    sideways = rotation in (90, 270)
    page_width = stored_height if sideways else stored_width
    page_height = stored_width if sideways else stored_height

    overlay_buffer = io.BytesIO()
    c = canvas.Canvas(overlay_buffer, pagesize=(page_width, page_height))
    draw(c, page_width, page_height)
    c.save()
    overlay_buffer.seek(0)

    matrix = _visible_to_page_matrix(rotation, left, bottom, stored_width, stored_height)
    # The page joins the output first and is stamped there: pypdf 7 refuses to change a page that is still only being read.
    stamped_page = writer.add_page(first_page)
    stamped_page.merge_transformed_page(PdfReader(overlay_buffer).pages[0], Transformation(matrix))
    for page in reader.pages[1:]:
        writer.add_page(page)

    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output.read()


def embed_qr_in_pdf(pdf_bytes: bytes, qr_bytes: bytes, document_id: str, position: str = "bottom_right") -> bytes:
    """
    Embed the QR code stamp into one of four corners of the first page of the PDF.
    Valid positions: "bottom_right" (default), "bottom_left", "top_left", "top_right".
    Includes a white background, thin border, DDVS label, and document ID.
    Returns the modified PDF as bytes.
    """

    def draw(c, page_width, page_height):
        box_x, box_y, box_w, box_h = stamp_box(page_width, page_height, position)

        # White background
        c.setFillColorRGB(1, 1, 1)
        c.setStrokeColorRGB(0.7, 0.7, 0.7)
        c.roundRect(box_x, box_y, box_w, box_h, 4, fill=1, stroke=1)

        # "DDVS Verified" label at top of box
        c.setFillColorRGB(0.05, 0.43, 0.72)
        c.setFont("Helvetica-Bold", 6)
        c.drawCentredString(box_x + box_w / 2, box_y + box_h - _LABEL_H + 0.05 * cm, "DDVS VERIFIED")

        # QR image
        from reportlab.lib.utils import ImageReader

        c.drawImage(
            ImageReader(io.BytesIO(qr_bytes)),
            box_x + _PADDING,
            box_y + _ID_H + _PADDING,
            width=_QR_SIZE,
            height=_QR_SIZE,
        )

        # Document ID at bottom of box
        c.setFillColorRGB(0.4, 0.4, 0.4)
        c.setFont("Helvetica", 4.5)
        short_id = document_id if len(document_id) <= 28 else document_id[:28]
        c.drawCentredString(box_x + box_w / 2, box_y + 0.06 * cm, short_id)

        # Diagonal watermark across the full page
        c.saveState()
        c.setFillColorRGB(0.05, 0.43, 0.72)
        c.setFont("Helvetica-Bold", 48)
        c.setFillAlpha(0.04)
        c.translate(page_width / 2, page_height / 2)
        c.rotate(45)
        c.drawCentredString(0, 0, "DDVS VERIFIED")
        c.restoreState()

    return _merge_overlay(pdf_bytes, draw)


def render_stamp_preview(pdf_bytes: bytes, sample_qr_bytes: bytes, position: str = "bottom_right") -> bytes:
    """The document with a SIMULATED stamp where the real one will go.

    The preview is deliberately unlike the real stamp (dashed red border, "SIMULATION" across
    it, no document ID, a QR that points nowhere) so nobody can mistake it for an issued document.
    """

    def draw(c, page_width, page_height):
        box_x, box_y, box_w, box_h = stamp_box(page_width, page_height, position)

        c.setFillColorRGB(1, 1, 1)
        c.setStrokeColorRGB(0.8, 0.1, 0.1)
        c.setDash(3, 2)
        c.setLineWidth(1)
        c.roundRect(box_x, box_y, box_w, box_h, 4, fill=1, stroke=1)
        c.setDash()

        from reportlab.lib.utils import ImageReader

        c.saveState()
        c.setFillAlpha(0.35)
        c.drawImage(
            ImageReader(io.BytesIO(sample_qr_bytes)),
            box_x + _PADDING,
            box_y + _ID_H + _PADDING,
            width=_QR_SIZE,
            height=_QR_SIZE,
        )
        c.restoreState()

        c.setFillColorRGB(0.8, 0.1, 0.1)
        c.setFont("Helvetica-Bold", 6)
        c.drawCentredString(box_x + box_w / 2, box_y + box_h - _LABEL_H + 0.05 * cm, "STAMP PREVIEW")
        c.setFont("Helvetica", 4.5)
        c.drawCentredString(box_x + box_w / 2, box_y + 0.06 * cm, "not a real QR code")

        c.saveState()
        c.setFont("Helvetica-Bold", 15)
        c.setFillAlpha(0.55)
        c.translate(box_x + box_w / 2, box_y + box_h / 2)
        c.rotate(35)
        c.drawCentredString(0, 0, "SIMULATION")
        c.restoreState()

    return _merge_overlay(pdf_bytes, draw)
