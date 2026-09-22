import io

from pypdf import PdfReader, PdfWriter
from reportlab.lib.units import cm
from reportlab.pdfgen import canvas


def embed_qr_in_pdf(pdf_bytes: bytes, qr_bytes: bytes, document_id: str, position: str = "bottom_right") -> bytes:
    """
    Embed the QR code stamp into one of four corners of the first page of the PDF.
    Valid positions: "bottom_right" (default), "bottom_left", "top_left", "top_right".
    Includes a white background, thin border, DVS label, and document ID.
    Returns the modified PDF as bytes.
    """
    qr_size   = 3.2 * cm
    padding   = 0.15 * cm
    margin    = 0  # flush to corner
    label_h   = 0.35 * cm
    id_h      = 0.3 * cm
    box_w     = qr_size + padding * 2
    box_h     = qr_size + padding * 2 + label_h + id_h

    reader = PdfReader(io.BytesIO(pdf_bytes))
    writer = PdfWriter()

    first_page  = reader.pages[0]
    page_width  = float(first_page.mediabox.width)
    page_height = float(first_page.mediabox.height)

    overlay_buffer = io.BytesIO()
    c = canvas.Canvas(overlay_buffer, pagesize=(page_width, page_height))

    # Calculate box coordinates based on requested corner position
    pos = (position or "bottom_right").strip().lower()
    if pos == "bottom_left":
        box_x = margin
        box_y = margin
    elif pos == "top_left":
        box_x = margin
        box_y = page_height - box_h - margin
    elif pos == "top_right":
        box_x = page_width - box_w - margin
        box_y = page_height - box_h - margin
    else:  # default to bottom_right
        box_x = page_width - box_w - margin
        box_y = margin

    # White background
    c.setFillColorRGB(1, 1, 1)
    c.setStrokeColorRGB(0.7, 0.7, 0.7)
    c.roundRect(box_x, box_y, box_w, box_h, 4, fill=1, stroke=1)

    # "DVS Verified" label at top of box
    c.setFillColorRGB(0.05, 0.43, 0.72)
    c.setFont("Helvetica-Bold", 6)
    c.drawCentredString(
        box_x + box_w / 2,
        box_y + box_h - label_h + 0.05 * cm,
        "DVS VERIFIED"
    )

    # QR image
    from reportlab.lib.utils import ImageReader
    qr_x = box_x + padding
    qr_y = box_y + id_h + padding
    c.drawImage(ImageReader(io.BytesIO(qr_bytes)), qr_x, qr_y, width=qr_size, height=qr_size)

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
    c.drawCentredString(0, 0, "DVS VERIFIED")
    c.restoreState()

    c.save()
    overlay_buffer.seek(0)

    overlay_page = PdfReader(overlay_buffer).pages[0]
    first_page.merge_page(overlay_page)

    writer.add_page(first_page)
    for page in reader.pages[1:]:
        writer.add_page(page)

    output = io.BytesIO()
    writer.write(output)
    output.seek(0)
    return output.read()
