from unittest.mock import MagicMock, patch
import pytest
from fastapi import HTTPException
import queue as stdlib_queue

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


def test_sandboxed_worker_timeout_kills_process_and_returns_400():
    valid_pdf = _make_minimal_pdf()

    mock_process = MagicMock()
    mock_process.is_alive.return_value = True

    mock_queue = MagicMock()
    mock_queue.get.side_effect = stdlib_queue.Empty

    mock_ctx = MagicMock()
    mock_ctx.Queue.return_value = mock_queue
    mock_ctx.Process.return_value = mock_process

    with patch("multiprocessing.get_context", return_value=mock_ctx):
        with pytest.raises(HTTPException) as exc_info:
            validate_pdf_content(valid_pdf)
        assert exc_info.value.status_code == 400
        assert "timed out" in exc_info.value.detail
        mock_process.kill.assert_called()
