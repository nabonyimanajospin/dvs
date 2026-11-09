"""Downloading many issued documents at once, as a ZIP or as one PDF to print.

Two promises: a document that cannot be included is always reported (never silently left out,
because nobody should print a pile of certificates and find one missing later), and the server
never holds an unreasonable amount of data in memory for one request.
"""

from __future__ import annotations

import io
import logging
import re
import tempfile
import unicodedata
import zipfile
from collections.abc import Iterable
from dataclasses import dataclass, field

from fastapi import HTTPException
from pypdf import PdfReader, PdfWriter
from sqlalchemy.orm import Session

from app.models.document import Document

logger = logging.getLogger(__name__)

MAX_DOCUMENTS = 200
MAX_TOTAL_BYTES = 150 * 1024 * 1024
# Joining PDFs into one keeps every page of every file in memory, several times over, so this limit is much lower
# than the ZIP's. A bigger set is still downloadable as a ZIP or in smaller groups.
MAX_PRINT_BYTES = 60 * 1024 * 1024
# A ZIP is built in a temporary file once it passes this size, then streamed, so it is never one big byte string.
SPOOL_BYTES = 16 * 1024 * 1024
NOTES_FILE = "NOT-INCLUDED.txt"
# Written into a combined print file, naming the documents in it. It is a label, never proof: anyone could add it,
# so it only lets the upload check explain "this is a print copy" instead of a bare "does not match".
PRINT_PACK_KEY = "/DDVSPrintPack"
PRINT_PACK_ID = re.compile(r"^[A-Za-z0-9\-_/]{3,100}$")


@dataclass
class StampedFile:
    public_document_id: str
    holder_name: str
    data: bytes

    @property
    def file_name(self) -> str:
        return f"{self.public_document_id}_{safe_name_part(self.holder_name)}.pdf"


@dataclass
class Collected:
    files: list[StampedFile] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)  # "ID: reason"


def safe_name_part(name: str | None) -> str:
    """A holder's name for a file name: accents become plain letters (José -> Jose), the rest is tidied."""
    plain = "".join(ch for ch in unicodedata.normalize("NFKD", name or "") if not unicodedata.combining(ch))
    tidy = re.sub(r"[^A-Za-z0-9]+", "_", plain).strip("_")
    return tidy[:60] or "document"


def collect_stamped_pdfs(
    db: Session,
    documents: Iterable[Document],
    institution_id,
    *,
    wanted_ids: list[str] | None = None,
) -> Collected:
    """Read every document's stamped PDF. Anything unreadable is listed in `missing`, not dropped quietly."""
    from app.services.artifact_access import (
        check_pdf_access,  # imported late: it pulls in storage
    )

    result = Collected()
    found_ids: set[str] = set()
    total = 0
    for document in documents:
        found_ids.add(document.public_document_id)
        try:
            data = check_pdf_access(db, document.public_document_id, staff_institution_id=institution_id)
        except HTTPException as exc:
            result.missing.append(f"{document.public_document_id}: {exc.detail}")
            continue
        except Exception as exc:  # storage trouble: report it, keep going
            logger.error("Could not read the stamped PDF for %s: %s", document.public_document_id, exc)
            result.missing.append(f"{document.public_document_id}: the file could not be read")
            continue
        total += len(data)
        if total > MAX_TOTAL_BYTES:
            raise HTTPException(
                status_code=413,
                detail="These documents are too large to download together. Download them in smaller groups.",
            )
        result.files.append(StampedFile(document.public_document_id, document.holder_name, data))

    for wanted in wanted_ids or []:
        if wanted not in found_ids:
            result.missing.append(f"{wanted}: no such document in your institution")

    result.files.sort(key=lambda item: (safe_name_part(item.holder_name).lower(), item.public_document_id))
    return result


def build_zip_file(collected: Collected):
    """The ZIP as a file object (in memory when small, a temporary file when large) and its size in bytes.

    The caller streams it with ``stream_file``, which also closes it."""
    spool = tempfile.SpooledTemporaryFile(max_size=SPOOL_BYTES)  # noqa: SIM115 - handed to the caller, who closes it
    # PDFs are already compressed, so a light level keeps the CPU time down without making the file bigger.
    with zipfile.ZipFile(spool, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as archive:
        for item in collected.files:
            archive.writestr(item.file_name, item.data)
        if collected.missing:
            note = (
                "These documents are NOT in this download. Do not assume the set is complete.\r\n\r\n"
                + "\r\n".join(collected.missing)
                + "\r\n"
            )
            archive.writestr(NOTES_FILE, note)
    size = spool.tell()
    spool.seek(0)
    return spool, size


def stream_file(fileobj, chunk_size: int = 64 * 1024):
    """Yield a file in chunks, then close it (it may be a temporary file that disappears on close)."""
    try:
        while True:
            chunk = fileobj.read(chunk_size)
            if not chunk:
                break
            yield chunk
    finally:
        fileobj.close()


def build_zip(collected: Collected) -> bytes:
    spool, _size = build_zip_file(collected)
    try:
        return spool.read()
    finally:
        spool.close()


def build_print_pdf(collected: Collected) -> bytes:
    """Every document one after the other in a single PDF (sorted by holder name), ready to print."""
    if not collected.files:
        raise HTTPException(status_code=404, detail="There are no documents to print.")
    if sum(len(item.data) for item in collected.files) > MAX_PRINT_BYTES:
        raise HTTPException(
            status_code=413,
            detail=(
                "These documents are too large to combine into one PDF. Download them as a ZIP, "
                "or print them in smaller groups."
            ),
        )
    if len(collected.files) == 1:
        # One document needs no joining: hand over the issued file itself, byte for byte, so it still passes an
        # upload check if it is sent on instead of being printed.
        return collected.files[0].data
    writer = PdfWriter()
    for item in collected.files:
        writer.append(PdfReader(io.BytesIO(item.data)))
    writer.add_metadata({
        "/Title": f"DDVS print copy ({len(collected.files)} documents)",
        "/Subject": "For printing on paper only. Each document is checked by its number or by its own issued file.",
        PRINT_PACK_KEY: ",".join(item.public_document_id for item in collected.files),
    })
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def print_pack_document_ids(content: bytes) -> list[str] | None:
    """The document numbers named in a DDVS print copy, or None when the file is not one. Never raises."""
    try:
        info = PdfReader(io.BytesIO(content)).metadata or {}
        raw = info.get(PRINT_PACK_KEY)
    except Exception:
        return None
    if not raw:
        return None
    ids = [part.strip() for part in str(raw).split(",")]
    return [part for part in ids if PRINT_PACK_ID.match(part)][:MAX_DOCUMENTS]


def print_file_name(collected: Collected, combined_name: str) -> str:
    """A single document keeps its own file name (it is the issued file); a combined print copy says what it is."""
    if len(collected.files) == 1:
        return collected.files[0].file_name
    return combined_name


def response_headers(collected: Collected, filename: str) -> dict[str, str]:
    headers = {
        "Content-Disposition": f'attachment; filename="{filename}"',
        "Cache-Control": "no-store",
        "Access-Control-Expose-Headers": "X-Missing-Count, X-Included-Count",
        "X-Included-Count": str(len(collected.files)),
    }
    if collected.missing:
        headers["X-Missing-Count"] = str(len(collected.missing))
    return headers
