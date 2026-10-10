import time
from multiprocessing import TimeoutError as PoolTimeout
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from app.services import upload_validation as uv
from app.services.upload_validation import validate_pdf_content


def _make_minimal_pdf() -> bytes:
    import io
    import pypdf
    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=612, height=792)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_valid_pdf_passes_sandboxed_validation():
    valid_pdf = _make_minimal_pdf()
    # Should not raise
    validate_pdf_content(valid_pdf)


def test_non_pdf_fails_immediately():
    with pytest.raises(HTTPException) as exc_info:
        validate_pdf_content(b"not a pdf at all")
    assert exc_info.value.status_code == 400
    assert "must be a valid PDF" in exc_info.value.detail


def test_corrupt_pdf_fails_in_sandbox():
    corrupt_pdf = b"%PDF-1.4\nCorrupt junk and broken binary data \x00\xff\xfe"
    with pytest.raises(HTTPException) as exc_info:
        validate_pdf_content(corrupt_pdf)
    assert exc_info.value.status_code == 400


def test_the_checker_processes_are_started_once_and_reused():
    """Starting a fresh Python for every file cost seconds each. After the first file the
    workers are warm, so checking more files is fast and uses the same worker group."""
    valid_pdf = _make_minimal_pdf()
    validate_pdf_content(valid_pdf)  # may start the workers
    first_pool = uv._pool
    assert first_pool is not None

    started = time.time()
    for _ in range(10):
        validate_pdf_content(valid_pdf)
    elapsed = time.time() - started

    assert uv._pool is first_pool
    assert elapsed < 5, f"10 warm checks took {elapsed:.1f}s (a fresh process per file took 2-4s each)"


def test_a_parse_that_runs_too_long_is_killed_and_the_next_file_gets_a_fresh_worker_group(monkeypatch):
    stuck = MagicMock()
    stuck.apply_async.return_value.get.side_effect = PoolTimeout
    monkeypatch.setattr(uv, "_pool", stuck)
    monkeypatch.setattr(uv, "_get_pool", lambda: stuck)

    with pytest.raises(HTTPException) as exc_info:
        validate_pdf_content(_make_minimal_pdf())

    assert exc_info.value.status_code == 400
    assert "timed out" in exc_info.value.detail
    stuck.terminate.assert_called()  # the runaway parse is stopped
    assert uv._pool is None  # so the next call builds a clean group


def test_a_crashed_worker_is_reported_as_a_bad_file_and_replaced(monkeypatch):
    broken = MagicMock()
    broken.apply_async.return_value.get.side_effect = RuntimeError("worker died")
    monkeypatch.setattr(uv, "_pool", broken)
    monkeypatch.setattr(uv, "_get_pool", lambda: broken)

    with pytest.raises(HTTPException) as exc_info:
        validate_pdf_content(_make_minimal_pdf())

    assert exc_info.value.status_code == 400
    broken.terminate.assert_called()
    assert uv._pool is None


def test_too_many_pages_is_a_413(monkeypatch):
    big = MagicMock()
    big.apply_async.return_value.get.return_value = {"ok": False, "error": "PDF exceeds maximum allowed pages (500)."}
    monkeypatch.setattr(uv, "_get_pool", lambda: big)
    with pytest.raises(HTTPException) as exc_info:
        validate_pdf_content(_make_minimal_pdf())
    assert exc_info.value.status_code == 413
