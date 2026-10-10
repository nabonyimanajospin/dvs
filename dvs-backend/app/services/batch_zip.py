"""ZIP checks for a saved certificate batch.

The spreadsheet import keeps its own loader. This reader reports every skipped
entry and refuses path tricks, symlinks, and compression bombs.
"""

from __future__ import annotations

import io
import re
import stat
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

from fastapi import HTTPException

from app.services.batch_limits import (
    BATCH_MAX_COMPRESSION_RATIO,
    BATCH_MAX_FILES,
    BATCH_MAX_PDF_BYTES,
    BATCH_MAX_UNCOMPRESSED_BYTES,
    BATCH_MAX_ZIP_BYTES,
)
from app.services.image_pdf import (
    IMAGE_SUFFIXES,
    image_to_pdf,
    is_supported_image,
    pdf_name_for,
)

_ARCHIVE_SUFFIXES = (".zip", ".tar", ".gz", ".tgz", ".7z", ".rar")
_NESTED_MAGIC = (b"PK\x03\x04", b"PK\x05\x06", b"\x1f\x8b", b"Rar!")


@dataclass
class ZipMember:
    filename: str
    data: bytes


@dataclass
class ZipReport:
    accepted: list[ZipMember] = field(default_factory=list)
    skipped: list[dict] = field(default_factory=list)


def display_filename(name: str) -> str:
    base = Path((name or "").replace("\\", "/")).name
    base = re.sub(r"[\x00-\x1f]", "", base).strip().strip(".")
    if not base or base in {".", ".."}:
        return "certificate.pdf"
    return base[:180]


def _unsafe_path(name: str) -> bool:
    if not name or "\x00" in name:
        return True
    normalized = name.replace("\\", "/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized):
        return True
    return any(part == ".." for part in normalized.split("/"))


def _is_symlink(info: zipfile.ZipInfo) -> bool:
    mode = (info.external_attr >> 16) & 0xFFFF
    return stat.S_ISLNK(mode)


def member_safety(info: zipfile.ZipInfo) -> tuple[str, str] | None:
    """Return ('reject' or 'skip', reason), or None when the member may be read."""
    name = info.filename or ""
    if info.is_dir():
        return ("skip", "Folder entries are ignored.")
    if _unsafe_path(name):
        return ("reject", f"{display_filename(name)} has an unsafe path.")
    if _is_symlink(info):
        return ("reject", f"{display_filename(name)} is a link inside the ZIP, which is not allowed.")
    if info.flag_bits & 0x1:
        return ("reject", "This ZIP is password protected.")
    lower = name.replace("\\", "/").lower()
    base = Path(lower).name
    if "__macosx" in lower.split("/") or base.startswith("."):
        return ("skip", f"{display_filename(name)} is a hidden file.")
    if base.endswith(_ARCHIVE_SUFFIXES):
        return ("skip", f"{display_filename(name)} is a nested archive.")
    if info.file_size and info.compress_size and (info.file_size / info.compress_size) > BATCH_MAX_COMPRESSION_RATIO:
        return (
            "reject",
            f"{display_filename(name)} expands {int(info.file_size / info.compress_size)} times, which is over the limit of {BATCH_MAX_COMPRESSION_RATIO}.",
        )
    if info.file_size > BATCH_MAX_PDF_BYTES:
        return ("skip", f"{display_filename(name)} is larger than 20 MB.")
    if not base.endswith((".pdf", *IMAGE_SUFFIXES)):
        return ("skip", f"{display_filename(name)} is not a PDF, JPG or PNG.")
    return None


def _unique_pdf_name(report: ZipReport, name: str) -> str:
    taken = {member.filename.casefold() for member in report.accepted}
    if name.casefold() not in taken:
        return name
    stem, number = Path(name).stem, 2
    while f"{stem} ({number}).pdf".casefold() in taken:
        number += 1
    return f"{stem} ({number}).pdf"


def _accept(report: ZipReport, name: str, payload: bytes) -> None:
    """Add a PDF as it is, turn a JPG or PNG into a one-page PDF, or say why it was skipped."""
    if payload.startswith(b"%PDF"):
        report.accepted.append(ZipMember(filename=name, data=payload))
        return
    if is_supported_image(payload):
        try:
            converted = image_to_pdf(payload)
        except ValueError as exc:
            report.skipped.append({"filename": name, "reason": f"{name} cannot be used: {exc}."})
            return
        if len(converted) > BATCH_MAX_PDF_BYTES:
            report.skipped.append({"filename": name, "reason": f"{name} is larger than 20 MB once converted."})
            return
        report.accepted.append(ZipMember(filename=_unique_pdf_name(report, pdf_name_for(name)), data=converted))
        return
    report.skipped.append({"filename": name, "reason": f"{name} is not a PDF, JPG or PNG."})


def inspect_zip(data: bytes) -> ZipReport:
    if len(data) > BATCH_MAX_ZIP_BYTES:
        raise HTTPException(status_code=413, detail="The ZIP is larger than 200 MB.")
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=400, detail="The ZIP file could not be opened.") from exc

    report = ZipReport()
    uncompressed = 0
    with archive:
        members = [info for info in archive.infolist() if not info.is_dir()]
        if len(members) > BATCH_MAX_FILES:
            raise HTTPException(status_code=400, detail=f"A batch can hold {BATCH_MAX_FILES} files.")
        for info in archive.infolist():
            safety = member_safety(info)
            if safety and safety[0] == "reject":
                raise HTTPException(status_code=400, detail=safety[1])
            if safety and safety[0] == "skip":
                if not info.is_dir():
                    report.skipped.append({"filename": display_filename(info.filename), "reason": safety[1]})
                continue
            if info.is_dir():
                continue
            uncompressed += info.file_size or 0
            if uncompressed > BATCH_MAX_UNCOMPRESSED_BYTES:
                raise HTTPException(status_code=400, detail="The ZIP expands to more than 200 MB.")
            try:
                payload = archive.read(info)
            except RuntimeError as exc:
                raise HTTPException(status_code=400, detail="A file in the ZIP could not be read.") from exc
            if len(payload) > BATCH_MAX_PDF_BYTES:
                report.skipped.append(
                    {"filename": display_filename(info.filename), "reason": f"{display_filename(info.filename)} is larger than 20 MB."}
                )
                continue
            if payload.startswith(_NESTED_MAGIC):
                report.skipped.append(
                    {
                        "filename": display_filename(info.filename),
                        "reason": f"{display_filename(info.filename)} is a nested archive.",
                    }
                )
                continue
            _accept(report, display_filename(info.filename), payload)
            if len(report.accepted) > BATCH_MAX_FILES:
                raise HTTPException(status_code=400, detail=f"A batch can hold {BATCH_MAX_FILES} files.")
    return report


def inspect_loose_pdfs(files: list[tuple[str, bytes]]) -> ZipReport:
    if len(files) > BATCH_MAX_FILES:
        raise HTTPException(status_code=400, detail=f"A batch can hold {BATCH_MAX_FILES} files.")
    report = ZipReport()
    total = 0
    for name, payload in files:
        safe = display_filename(name)
        total += len(payload)
        if total > BATCH_MAX_UNCOMPRESSED_BYTES:
            raise HTTPException(status_code=400, detail="The upload is larger than 200 MB.")
        if payload.startswith(_NESTED_MAGIC):
            report.skipped.append({"filename": safe, "reason": f"{safe} is a nested archive."})
            continue
        if len(payload) > BATCH_MAX_PDF_BYTES:
            report.skipped.append({"filename": safe, "reason": f"{safe} is larger than 20 MB."})
            continue
        _accept(report, safe, payload)
    return report
