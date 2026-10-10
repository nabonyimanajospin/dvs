"""ZIP safety for saved batches. The spreadsheet loader is not used here."""

import io
import stat
import zipfile

import pytest
from fastapi import HTTPException

from app.services.batch_zip import inspect_zip, member_safety


def _zip(members: list[tuple[str, bytes]]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, payload in members:
            archive.writestr(name, payload)
    return buffer.getvalue()


def _pdf(label: bytes) -> bytes:
    return b"%PDF-1.4\n" + label + b"\n%%EOF\n"


def test_skipped_entries_keep_their_reasons():
    report = inspect_zip(
        _zip(
            [
                ("certs/aline.pdf", _pdf(b"aline")),
                ("notes.txt", b"hello"),
                ("__MACOSX/._aline.pdf", b"junk"),
                ("nested.zip", b"PK\x03\x04fake"),
                ("looks.pdf", b"PK\x03\x04not-a-pdf"),
            ]
        )
    )
    reasons = {item["filename"]: item["reason"] for item in report.skipped}
    assert [item.filename for item in report.accepted] == ["aline.pdf"]
    assert "not a PDF" in reasons["notes.txt"]
    assert "hidden" in reasons["_aline.pdf"].lower() or "hidden" in reasons.get("._aline.pdf", "").lower()
    assert "nested archive" in reasons["nested.zip"]
    assert "nested archive" in reasons["looks.pdf"]


def test_symlink_rejects_the_archive():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        info = zipfile.ZipInfo("evil.pdf")
        info.create_system = 3
        info.external_attr = (stat.S_IFLNK | 0o777) << 16
        info.compress_type = zipfile.ZIP_STORED
        archive.writestr(info, b"elsewhere")
    with pytest.raises(HTTPException) as exc:
        inspect_zip(buffer.getvalue())
    assert exc.value.status_code == 400
    assert "link" in str(exc.value.detail).lower()


def test_compression_ratio_rejects_the_archive():
    info = zipfile.ZipInfo("bomb.pdf")
    info.file_size = 50_000_000
    info.compress_size = 100
    safety = member_safety(info)
    assert safety is not None
    assert safety[0] == "reject"
    assert "100" in safety[1] or "times" in safety[1]


def test_path_traversal_rejects_the_archive():
    info = zipfile.ZipInfo("../secret.pdf")
    info.file_size = 20
    info.compress_size = 20
    safety = member_safety(info)
    assert safety is not None
    assert safety[0] == "reject"
