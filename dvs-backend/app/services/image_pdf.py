"""Photos and scans (JPG, PNG) become one-page PDFs.

Institutions often hold a certificate only as a photo or a scan. Turning it into a PDF at the
door means the rest of the system (matching, stamping, signing, verifying) works on one kind of
file. The type is decided by the file's content, never by its name.
"""

from __future__ import annotations

import io
from pathlib import Path

from fastapi import HTTPException
from PIL import Image, ImageOps
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.units import cm
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

# A 50 megapixel image is already larger than any phone or flatbed scan of a certificate. A
# bigger one is refused before it is decoded, so a tiny file cannot expand into gigabytes.
MAX_IMAGE_PIXELS = 50_000_000
_JPEG_MAGIC = b"\xff\xd8\xff"
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
IMAGE_SUFFIXES = (".jpg", ".jpeg", ".png")


def is_supported_image(data: bytes) -> bool:
    return data.startswith(_JPEG_MAGIC) or data.startswith(_PNG_MAGIC)


def image_to_pdf(data: bytes, formats: tuple[str, ...] = ("JPEG", "PNG")) -> bytes:
    """One page, sized A4 to the picture's orientation, picture centred. Raises ValueError.

    The same picture always gives the same bytes, so a photo that was already registered is recognised."""
    try:
        image = Image.open(io.BytesIO(data), formats=formats)
        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise ValueError("the picture is too large")
        image = ImageOps.exif_transpose(image)  # phone photos carry their rotation in metadata
        image.load()
    except ValueError:
        raise
    except Exception as exc:  # corrupt, truncated or not really an image
        raise ValueError("the picture could not be read") from exc

    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        flattened = Image.new("RGB", image.size, "white")
        flattened.paste(image.convert("RGBA"), mask=image.convert("RGBA").split()[-1])
        image = flattened
    else:
        image = image.convert("RGB")

    jpeg = io.BytesIO()
    image.save(jpeg, format="JPEG", quality=90)  # keeps the PDF small; photos do not need lossless
    jpeg.seek(0)

    page = landscape(A4) if image.width > image.height else A4
    margin = 1 * cm
    box_w, box_h = page[0] - 2 * margin, page[1] - 2 * margin
    scale = min(box_w / image.width, box_h / image.height)
    width, height = image.width * scale, image.height * scale

    out = io.BytesIO()
    pdf = canvas.Canvas(out, pagesize=page, invariant=1)
    pdf.drawImage(ImageReader(jpeg), (page[0] - width) / 2, (page[1] - height) / 2, width=width, height=height)
    pdf.save()
    return out.getvalue()


def pdf_name_for(filename: str) -> str:
    """photo.jpg -> photo.pdf"""
    return Path(filename or "document").stem[:170] + ".pdf"


def stored_pdf_name(filename: str | None) -> str:
    """The name to keep for an uploaded file once it is a PDF."""
    name = Path(filename or "document.pdf").name
    return name if name.lower().endswith(".pdf") else pdf_name_for(name)


def ensure_pdf_bytes(content: bytes) -> bytes:
    """PDFs pass through unchanged. JPG and PNG become a PDF. Anything else is left for the
    normal PDF check to refuse."""
    if is_supported_image(content):
        try:
            return image_to_pdf(content)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=f"This picture cannot be used: {exc}.") from exc
    return content
