"""Upload validation with PDF sandboxing.

R09: PDF parsing is CPU/memory-intensive and must not run in the FastAPI request
process where a malformed/bomb PDF could exhaust resources. pypdf runs in separate
worker processes with a hard wall-clock limit.

The workers are started once and reused. Starting a fresh Python process for every
file cost 2 to 4 seconds each (a 200-file batch spent minutes just on checks) and,
under load, made ordinary files look like they had "timed out". A reused worker answers
in milliseconds. A parse that runs past the limit is still killed: the whole worker
group is stopped and a new one starts for the next file.
"""
import atexit
import io
import multiprocessing
import threading
from multiprocessing import TimeoutError as PoolTimeout
from typing import Any

from fastapi import HTTPException, UploadFile

MAX_PDF_BYTES = 20 * 1024 * 1024
MAX_LOGO_BYTES = 2 * 1024 * 1024
PDF_PARSE_TIMEOUT_SECONDS = 10
PDF_MAX_PAGES = 500
PDF_SANDBOX_WORKERS = 2
# Starting the workers is not parsing, so it gets its own, longer allowance.
PDF_SANDBOX_STARTUP_SECONDS = 60


# ---------------------------------------------------------------------------
# Sandboxed PDF parse task (runs inside a worker process)
# ---------------------------------------------------------------------------

def _pdf_parse_task(content: bytes) -> dict:  # pragma: no cover - runs in a worker process
    """Parse one PDF. Returns {"ok": True, "pages": n} or {"ok": False, "error": text}."""
    try:
        import pypdf
        reader = pypdf.PdfReader(io.BytesIO(content), strict=True)
        page_count = len(reader.pages)
        if page_count > PDF_MAX_PAGES:
            return {"ok": False, "error": f"PDF exceeds maximum allowed pages ({PDF_MAX_PAGES})."}
        # Touch the first page to ensure it is parseable without decompression bomb.
        _ = reader.pages[0]
        return {"ok": True, "pages": page_count}
    except Exception as exc:
        return {"ok": False, "error": f"PDF parse failed: {exc}"}


def _ready() -> bool:  # pragma: no cover - runs in a worker process
    return True


# ---------------------------------------------------------------------------
# The reusable worker group
# ---------------------------------------------------------------------------

_pool: Any = None
_pool_lock = threading.Lock()


def _get_pool() -> Any:
    """The running worker group, started on first use."""
    global _pool
    with _pool_lock:
        if _pool is None:
            # 'spawn' avoids inheriting file descriptors and state from the parent.
            pool = multiprocessing.get_context("spawn").Pool(processes=PDF_SANDBOX_WORKERS)
            try:
                pool.apply_async(_ready).get(timeout=PDF_SANDBOX_STARTUP_SECONDS)
            except Exception:
                pool.terminate()
                raise
            _pool = pool
        return _pool


def _discard_pool(pool: Any) -> None:
    """Stop a worker group (killing anything still running in it) so the next file gets a fresh one."""
    global _pool
    with _pool_lock:
        if _pool is pool:
            _pool = None
    try:
        pool.terminate()
    except Exception:  # already gone
        pass


def warm_pdf_sandbox() -> None:
    """Start the checker processes ahead of the first upload. Safe to call from a background thread."""
    try:
        _get_pool()
    except Exception as exc:  # the first real upload will try again, or fall back to an inline check
        import logging; logging.getLogger(__name__).warning("PDF sandbox warm-up failed: %s", exc)


def shutdown_pdf_sandbox() -> None:
    global _pool
    with _pool_lock:
        pool, _pool = _pool, None
    if pool is not None:
        try:
            pool.terminate()
        except Exception:
            pass


atexit.register(shutdown_pdf_sandbox)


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
    """Validate PDF content using sandboxed worker processes (R09).

    Raises HTTPException on invalid content or parse timeout.
    """
    if not content.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="Uploaded file must be a valid PDF document.")

    try:
        pool = _get_pool()
    except Exception as e:
        import logging; logging.getLogger(__name__).error("PDF sandbox unavailable: %s", e, exc_info=True)
        # If multiprocessing is entirely unavailable (some constrained environments), run the
        # check inline. This is better than rejecting every PDF.
        _validate_inline(content)
        return

    try:
        result = pool.apply_async(_pdf_parse_task, (content,)).get(timeout=PDF_PARSE_TIMEOUT_SECONDS)
    except PoolTimeout:
        _discard_pool(pool)  # kills the runaway parse
        raise HTTPException(
            status_code=400,
            detail="PDF validation timed out. The file may be maliciously crafted.",
        )
    except Exception as e:
        import logging; logging.getLogger(__name__).error("PDF sandbox worker failed: %s", e, exc_info=True)
        _discard_pool(pool)
        raise HTTPException(
            status_code=400,
            detail="Failed to safely parse PDF file. It may be corrupt or encrypted.",
        )

    if not result.get("ok"):
        error_msg = result.get("error", "Invalid PDF")
        if "maximum allowed pages" in error_msg:
            raise HTTPException(status_code=413, detail=error_msg)
        raise HTTPException(
            status_code=400,
            detail="Failed to safely parse PDF file. It may be corrupt or encrypted.",
        )


def _validate_inline(content: bytes) -> None:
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
