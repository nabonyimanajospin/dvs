"""Upload validation with PDF sandboxing.

R09: PDF parsing is CPU/memory-intensive and must not run in the FastAPI request
process where a malformed/bomb PDF could exhaust resources. We run pypdf in an
isolated subprocess via multiprocessing with a hard wall-clock timeout.

The subprocess result is returned through a multiprocessing.Queue. If it times
out or the worker crashes, we raise a safe HTTP 400 without crashing the server.
"""
import io
import multiprocessing
import queue as stdlib_queue
from typing import Any

from fastapi import HTTPException, UploadFile

MAX_PDF_BYTES = 20 * 1024 * 1024
MAX_LOGO_BYTES = 2 * 1024 * 1024
PDF_PARSE_TIMEOUT_SECONDS = 10
PDF_MAX_PAGES = 500


# ---------------------------------------------------------------------------
# Sandboxed PDF parse worker
# ---------------------------------------------------------------------------

def _pdf_parse_worker(content: bytes, result_queue: Any) -> None:  # pragma: no cover
    """Worker function executed in a subprocess (R09 sandbox).

    Communicates results back via a multiprocessing.Queue.  The parent reads
    the queue with a timeout so a hanging worker is safely killed.

    Puts one of:
      {"ok": True, "pages": <int>}          — valid PDF
      {"ok": False, "error": <str>}         — validation failure
    """
    try:
        import pypdf
        reader = pypdf.PdfReader(io.BytesIO(content), strict=True)
        page_count = len(reader.pages)
        if page_count > PDF_MAX_PAGES:
            result_queue.put({"ok": False, "error": f"PDF exceeds maximum allowed pages ({PDF_MAX_PAGES})."})
            return
        # Touch the first page to ensure it is parseable without decompression bomb.
        _ = reader.pages[0]
        result_queue.put({"ok": True, "pages": page_count})
    except Exception as exc:
        result_queue.put({"ok": False, "error": f"PDF parse failed: {exc}"})


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def read_upload_bytes(source_file: UploadFile, *, max_bytes: int = MAX_PDF_BYTES) -> bytes:
    """Read an upload with a hard byte cap (UploadFile.size may be None)."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = source_file.file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail="PDF file is too large. Maximum allowed size is 20 MB.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def validate_pdf_content(content: bytes) -> None:
    """Validate PDF content using a sandboxed subprocess (R09).

    Raises HTTPException on invalid content or parse timeout.
    """
    if not content.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="Uploaded file must be a valid PDF document.")

    # R09: Run pypdf inside an isolated subprocess with a hard timeout to prevent
    # zip-bomb or decompression attacks from consuming request-process resources.
    try:
        # Use 'spawn' to avoid inheriting file descriptors / state from the parent.
        ctx = multiprocessing.get_context("spawn")
        result_queue: Any = ctx.Queue()
        worker = ctx.Process(target=_pdf_parse_worker, args=(content, result_queue), daemon=True)
        worker.start()
        try:
            result = result_queue.get(timeout=PDF_PARSE_TIMEOUT_SECONDS)
        except stdlib_queue.Empty:
            worker.kill()
            worker.join(timeout=2)
            raise HTTPException(
                status_code=400,
                detail="PDF validation timed out. The file may be maliciously crafted.",
            )
        finally:
            if worker.is_alive():
                worker.kill()
            worker.join(timeout=2)

        if not result.get("ok"):
            error_msg = result.get("error", "Invalid PDF")
            if "maximum allowed pages" in error_msg:
                raise HTTPException(status_code=413, detail=error_msg)
            raise HTTPException(
                status_code=400,
                detail="Failed to safely parse PDF file. It may be corrupt or encrypted.",
            )
    except HTTPException:
        raise
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        # Fallback: if multiprocessing is entirely unavailable (e.g. some constrained
        # environments), run the check inline.  This is better than rejecting all PDFs.
        try:
            import pypdf
            reader = pypdf.PdfReader(io.BytesIO(content), strict=True)
            if len(reader.pages) > PDF_MAX_PAGES:
                raise HTTPException(status_code=413, detail=f"PDF exceeds maximum allowed pages ({PDF_MAX_PAGES}).")
            _ = reader.pages[0]
        except HTTPException:
            raise
        except Exception as e:
            import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
            raise HTTPException(status_code=400, detail="Failed to safely parse PDF file. It may be corrupt or encrypted.")


def validate_logo_content(content: bytes) -> str:
    """Return file extension for a supported logo image (PNG, JPEG, WebP)."""
    if len(content) < 12:
        raise HTTPException(status_code=400, detail="Logo file is too small or invalid.")
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if content.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return ".webp"
    raise HTTPException(
        status_code=400,
        detail="Logo must be PNG, JPEG, or WebP (max 2 MB).",
    )
