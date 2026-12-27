"""Photos and scans (JPG, PNG) are accepted and turned into one-page PDFs."""
import io
import zipfile

import pypdf
import pytest
from fastapi import HTTPException
from PIL import Image

from app.services.batch_zip import inspect_loose_pdfs, inspect_zip
from app.services.image_pdf import (
    ensure_pdf_bytes,
    image_to_pdf,
    is_supported_image,
    pdf_name_for,
    stored_pdf_name,
)


def _image(fmt: str, size=(400, 300), color="white", mode="RGB") -> bytes:
    buf = io.BytesIO()
    Image.new(mode, size, color).save(buf, format=fmt)
    return buf.getvalue()


def _page_size(pdf_bytes: bytes) -> tuple[float, float]:
    page = pypdf.PdfReader(io.BytesIO(pdf_bytes)).pages[0]
    return float(page.mediabox.width), float(page.mediabox.height)


def _tiny_pdf() -> bytes:
    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=200, height=200)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def test_a_wide_picture_becomes_a_landscape_page_and_a_tall_one_portrait():
    wide = _page_size(image_to_pdf(_image("JPEG", (800, 400))))
    tall = _page_size(image_to_pdf(_image("PNG", (400, 800))))
    assert wide[0] > wide[1]
    assert tall[1] > tall[0]


def test_the_result_is_a_single_valid_pdf_even_for_a_transparent_png():
    pdf_bytes = image_to_pdf(_image("PNG", (300, 300), color=(255, 0, 0, 0), mode="RGBA"))
    assert pdf_bytes.startswith(b"%PDF")
    assert len(pypdf.PdfReader(io.BytesIO(pdf_bytes)).pages) == 1


def test_the_type_comes_from_the_content_not_the_name():
    assert is_supported_image(_image("JPEG")) and is_supported_image(_image("PNG"))
    assert not is_supported_image(b"%PDF-1.4 text")
    assert not is_supported_image(b"GIF89a....")


def test_a_corrupt_or_oversized_picture_is_refused_with_a_reason():
    with pytest.raises(ValueError):
        image_to_pdf(_image("PNG")[:60])  # truncated
    with pytest.raises(ValueError, match="too large"):
        image_to_pdf(_image("PNG", (8000, 8000)))  # 64 megapixels but only a few KB on disk


def test_ensure_pdf_bytes_converts_pictures_and_leaves_everything_else():
    pdf_bytes = _tiny_pdf()
    assert ensure_pdf_bytes(pdf_bytes) == pdf_bytes
    assert ensure_pdf_bytes(_image("JPEG")).startswith(b"%PDF")
    assert ensure_pdf_bytes(b"just text") == b"just text"  # the normal PDF check refuses this later
    with pytest.raises(HTTPException) as caught:
        ensure_pdf_bytes(_image("PNG", (8000, 8000)))
    assert caught.value.status_code == 422


def test_names_follow_the_converted_file():
    assert pdf_name_for("Alice scan.JPG") == "Alice scan.pdf"
    assert stored_pdf_name("photo.png") == "photo.pdf"
    assert stored_pdf_name("cert.PDF") == "cert.PDF"
    assert stored_pdf_name(None) == "document.pdf"


def test_a_zip_with_pdfs_and_pictures_accepts_both_and_reports_the_rest():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        archive.writestr("a.pdf", _tiny_pdf())
        archive.writestr("scans/b.jpg", _image("JPEG"))
        archive.writestr("scans/c.png", _image("PNG"))
        archive.writestr("notes.txt", b"hello")
        archive.writestr("fake.jpg", b"this is not really a picture")
    report = inspect_zip(buf.getvalue())
    assert sorted(member.filename for member in report.accepted) == ["a.pdf", "b.pdf", "c.pdf"]
    assert all(member.data.startswith(b"%PDF") for member in report.accepted)
    reasons = {item["filename"]: item["reason"] for item in report.skipped}
    assert "notes.txt" in reasons and "fake.jpg" in reasons
    assert "not a PDF, JPG or PNG" in reasons["fake.jpg"]


def test_a_picture_and_a_pdf_with_the_same_name_do_not_overwrite_each_other():
    report = inspect_loose_pdfs([("alice.pdf", _tiny_pdf()), ("alice.jpg", _image("JPEG"))])
    names = sorted(member.filename for member in report.accepted)
    assert names == ["alice (2).pdf", "alice.pdf"]


def test_loose_files_accept_pictures_too():
    report = inspect_loose_pdfs([("one.jpeg", _image("JPEG")), ("two.txt", b"x")])
    assert [member.filename for member in report.accepted] == ["one.pdf"]
    assert report.skipped and report.skipped[0]["filename"] == "two.txt"


def _zip_with(name: str, data: bytes) -> bytes:
    import io
    import zipfile

    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr(name, data)
    return out.getvalue()


def test_a_zip_picture_must_be_what_its_name_says():
    """A TIFF renamed to .jpg never reaches the TIFF decoder, in a ZIP or on its own."""
    import io

    import pytest
    from fastapi import HTTPException
    from PIL import Image

    from app.services.bulk_document_service import load_pdfs_from_zip

    picture = Image.new("RGB", (40, 40), "white")
    tiff, png = io.BytesIO(), io.BytesIO()
    picture.save(tiff, "TIFF")
    picture.save(png, "PNG")

    with pytest.raises(HTTPException) as refused:
        load_pdfs_from_zip(_zip_with("scan.jpg", tiff.getvalue()))
    assert refused.value.status_code == 400
    assert load_pdfs_from_zip(_zip_with("scan.png", png.getvalue()))["scan.png"].startswith(b"%PDF")


def test_a_zip_picture_with_too_many_pixels_is_refused_before_it_is_decoded(monkeypatch):
    import io

    import pytest
    from fastapi import HTTPException
    from PIL import Image

    from app.services import image_pdf
    from app.services.bulk_document_service import load_pdfs_from_zip

    monkeypatch.setattr(image_pdf, "MAX_IMAGE_PIXELS", 100)
    png = io.BytesIO()
    Image.new("RGB", (40, 40), "white").save(png, "PNG")
    with pytest.raises(HTTPException) as refused:
        load_pdfs_from_zip(_zip_with("scan.png", png.getvalue()))
    assert "too large" in refused.value.detail
