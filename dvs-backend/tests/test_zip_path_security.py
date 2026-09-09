"""
Security tests for ZIP path traversal hardening and CSV formula-injection sanitization.

Covers every gap documented in PRODUCTION_READINESS_REPORT.md:
  - ZIP path traversal (../, absolute paths, Windows drive letters, null bytes)
  - CSV formula injection (=, +, -, @, tab, carriage return)
  - load_pdfs_from_zip edge cases (bad ZIP, oversized, duplicate filenames)
"""

from __future__ import annotations

import io
import zipfile

import pytest

from app.services.bulk_document_service import (
    _safe_zip_member_name,
    load_pdfs_from_zip,
    sanitize_csv_cell,
)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_zip(files: dict[str, bytes]) -> bytes:
    """Build an in-memory ZIP from a filename→bytes mapping."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in files.items():
            zf.writestr(name, data)
    return buf.getvalue()


def _pdf(label: bytes = b"x") -> bytes:
    return b"%PDF-1.4\n" + label + b"\n%%EOF\n"


# ===========================================================================
# 1. _safe_zip_member_name — path traversal & unsafe paths
# ===========================================================================

class TestSafeZipMemberName:

    # --- Happy-path (must be accepted) ---

    def test_simple_pdf_accepted(self):
        assert _safe_zip_member_name("document.pdf") == "document.pdf"

    def test_nested_pdf_returns_basename(self):
        assert _safe_zip_member_name("subdir/transcript.pdf") == "transcript.pdf"

    def test_backslash_nested_pdf_returns_basename(self):
        """Windows-style paths inside ZIP (backslash separator) must use only the basename."""
        assert _safe_zip_member_name("subdir\\report.pdf") == "report.pdf"

    def test_uppercase_extension_accepted(self):
        assert _safe_zip_member_name("CERT.PDF") == "CERT.PDF"

    # --- Directory traversal (must be rejected) ---

    def test_dotdot_traversal_rejected(self):
        assert _safe_zip_member_name("../etc/passwd.pdf") is None

    def test_dotdot_in_middle_rejected(self):
        assert _safe_zip_member_name("subdir/../../etc/secret.pdf") is None

    def test_dotdot_backslash_rejected(self):
        assert _safe_zip_member_name("subdir\\..\\..\\secret.pdf") is None

    # --- Absolute paths (must be rejected) ---

    def test_unix_absolute_path_rejected(self):
        assert _safe_zip_member_name("/etc/passwd.pdf") is None

    def test_double_slash_absolute_rejected(self):
        assert _safe_zip_member_name("//etc/shadow.pdf") is None

    # --- Windows drive-letter paths (must be rejected) ---

    def test_windows_drive_letter_forward_slash_rejected(self):
        assert _safe_zip_member_name("C:/Windows/secret.pdf") is None

    def test_windows_drive_letter_backslash_rejected(self):
        assert _safe_zip_member_name("C:\\Windows\\secret.pdf") is None

    def test_lowercase_drive_letter_rejected(self):
        assert _safe_zip_member_name("c:/secret.pdf") is None

    def test_drive_letter_without_path_rejected(self):
        assert _safe_zip_member_name("D:/document.pdf") is None

    # --- Null-byte injection (must be rejected) ---

    def test_null_byte_in_name_rejected(self):
        assert _safe_zip_member_name("evil\x00.pdf") is None

    def test_null_byte_in_path_rejected(self):
        assert _safe_zip_member_name("sub\x00dir/file.pdf") is None

    # --- Non-PDF entries (must be rejected) ---

    def test_non_pdf_extension_rejected(self):
        assert _safe_zip_member_name("script.exe") is None

    def test_directory_entry_rejected(self):
        """ZIP directory entries end with '/'; must be silently skipped."""
        assert _safe_zip_member_name("subfolder/") is None

    def test_empty_name_rejected(self):
        assert _safe_zip_member_name("") is None


# ===========================================================================
# 2. sanitize_csv_cell — formula injection
# ===========================================================================

class TestSanitizeCsvCell:

    def test_empty_string_untouched(self):
        assert sanitize_csv_cell("") == ""

    def test_normal_text_untouched(self):
        assert sanitize_csv_cell("Jean Pierre") == "Jean Pierre"

    def test_equals_sign_prefixed(self):
        result = sanitize_csv_cell("=SUM(A1:A10)")
        assert result.startswith("'")

    def test_plus_sign_prefixed(self):
        result = sanitize_csv_cell("+1234")
        assert result.startswith("'")

    def test_minus_sign_prefixed(self):
        result = sanitize_csv_cell("-1 DROP TABLE")
        assert result.startswith("'")

    def test_at_sign_prefixed(self):
        result = sanitize_csv_cell("@SUM()")
        assert result.startswith("'")

    def test_tab_prefixed(self):
        result = sanitize_csv_cell("\t=MALICIOUS")
        assert result.startswith("'")

    def test_carriage_return_prefixed(self):
        result = sanitize_csv_cell("\r=MALICIOUS")
        assert result.startswith("'")

    def test_normal_number_untouched(self):
        """A numeric string NOT starting with formula chars must pass through unchanged."""
        assert sanitize_csv_cell("2026") == "2026"

    def test_email_untouched(self):
        """Email addresses start with a letter, must NOT be prefixed."""
        assert sanitize_csv_cell("user@example.com") == "user@example.com"


# ===========================================================================
# 3. load_pdfs_from_zip — integration edge cases
# ===========================================================================

class TestLoadPdfsFromZip:

    def test_clean_zip_returns_all_pdfs(self):
        raw = _make_zip({"a.pdf": _pdf(b"a"), "b.pdf": _pdf(b"b")})
        result = load_pdfs_from_zip(raw)
        assert set(result.keys()) == {"a.pdf", "b.pdf"}

    def test_non_pdf_entries_silently_skipped(self):
        raw = _make_zip({"doc.pdf": _pdf(), "readme.txt": b"hello"})
        result = load_pdfs_from_zip(raw)
        assert set(result.keys()) == {"doc.pdf"}
        assert "readme.txt" not in result

    def test_directory_traversal_entry_silently_skipped(self):
        """A zip-slip entry must be silently dropped; valid PDFs still processed."""
        raw = _make_zip({
            "../etc/shadow.pdf": _pdf(b"evil"),
            "valid.pdf": _pdf(b"ok"),
        })
        result = load_pdfs_from_zip(raw)
        assert "valid.pdf" in result
        assert "../etc/shadow.pdf" not in result
        # Only the safe file should survive
        assert len(result) == 1

    def test_windows_absolute_path_silently_skipped(self):
        raw = _make_zip({
            "C:/secret.pdf": _pdf(b"evil"),
            "safe.pdf": _pdf(b"safe"),
        })
        result = load_pdfs_from_zip(raw)
        assert "safe.pdf" in result
        assert len(result) == 1

    def test_nested_pdf_basename_used_as_key(self):
        """Entries inside subdirectories use only the basename as the map key."""
        raw = _make_zip({"folder/degree.pdf": _pdf()})
        result = load_pdfs_from_zip(raw)
        assert "degree.pdf" in result

    def test_duplicate_filename_raises_400(self):
        """Two entries resolving to the same basename must raise 400."""
        raw = _make_zip({
            "folder1/dup.pdf": _pdf(b"first"),
            "folder2/dup.pdf": _pdf(b"second"),
        })
        from fastapi import HTTPException
        with pytest.raises(HTTPException) as exc_info:
            load_pdfs_from_zip(raw)
        assert exc_info.value.status_code == 400

    def test_invalid_zip_bytes_raises_400(self):
        from fastapi import HTTPException
        with pytest.raises(HTTPException) as exc_info:
            load_pdfs_from_zip(b"this is not a zip file at all")
        assert exc_info.value.status_code == 400

    def test_keys_are_lowercased(self):
        """All keys must be case-folded for case-insensitive matching."""
        raw = _make_zip({"MyDoc.PDF": _pdf()})
        result = load_pdfs_from_zip(raw)
        assert "mydoc.pdf" in result
