"""Bulk downloads must not hold every file twice in memory, and a print PDF that is too big says so."""
import io
import zipfile

import pypdf
import pytest
from fastapi import HTTPException
from reportlab.pdfgen import canvas

from app.services import bulk_download
from app.services.bulk_download import (
    Collected,
    StampedFile,
    build_print_pdf,
    build_zip,
    build_zip_file,
    stream_file,
)


def _pdf(text="x") -> bytes:
    buffer = io.BytesIO()
    page = canvas.Canvas(buffer)
    page.drawString(72, 720, text)
    page.save()
    return buffer.getvalue()


def _collected(count=3, missing=None) -> Collected:
    return Collected(files=[StampedFile(f"ID-{i}", f"Holder {i}", _pdf(f"doc {i}")) for i in range(count)], missing=missing or [])


def test_the_zip_file_holds_every_document_and_reports_its_size():
    spool, size = build_zip_file(_collected(3, missing=["ID-9: no such document"]))
    try:
        data = spool.read()
        assert len(data) == size
        archive = zipfile.ZipFile(io.BytesIO(data))
        names = archive.namelist()
        assert len([n for n in names if n.endswith(".pdf")]) == 3 and bulk_download.NOTES_FILE in names
    finally:
        spool.close()


def test_build_zip_is_the_same_archive_as_before():
    archive = zipfile.ZipFile(io.BytesIO(build_zip(_collected(2))))
    assert sorted(archive.namelist()) == sorted(f"ID-{i}_Holder_{i}.pdf" for i in range(2))
    assert archive.testzip() is None


def test_a_large_zip_spills_to_disk_instead_of_staying_in_memory(monkeypatch):
    monkeypatch.setattr(bulk_download, "SPOOL_BYTES", 1024)
    spool, size = build_zip_file(_collected(5))
    try:
        assert size > 1024
        assert getattr(spool, "_rolled", False), "past the threshold the data must live in a temporary file"
    finally:
        spool.close()


def test_streaming_sends_everything_in_chunks_and_closes_the_file():
    spool, size = build_zip_file(_collected(3))
    chunks = list(stream_file(spool, chunk_size=256))
    assert len(chunks) > 1 and sum(len(c) for c in chunks) == size
    assert spool.closed


def test_the_zip_is_valid_when_read_back_from_the_stream():
    spool, _ = build_zip_file(_collected(4))
    assert zipfile.ZipFile(io.BytesIO(b"".join(stream_file(spool)))).testzip() is None


def test_a_print_pdf_over_the_size_limit_is_refused_with_advice(monkeypatch):
    monkeypatch.setattr(bulk_download, "MAX_PRINT_BYTES", 500)
    with pytest.raises(HTTPException) as refused:
        build_print_pdf(_collected(5))
    assert refused.value.status_code == 413
    assert "ZIP" in refused.value.detail and "smaller" in refused.value.detail


def test_a_print_pdf_within_the_limit_still_combines_every_document():
    combined = pypdf.PdfReader(io.BytesIO(build_print_pdf(_collected(3))))
    assert len(combined.pages) == 3
