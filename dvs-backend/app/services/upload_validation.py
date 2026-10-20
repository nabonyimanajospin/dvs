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
import re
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
# Active content
# ---------------------------------------------------------------------------

ACTIVE_CONTENT_MESSAGE = (
    "This PDF contains scripts, embedded files or actions that run programs, which are not allowed on an "
    "official document. Open it and save it again as a plain PDF (for example with Print to PDF), then upload that."
)

# Actions that run code, start programs, send data out or play media. Opening a page, a named place in the
# document or a web link is ordinary and is not on this list.
_DANGEROUS_ACTIONS = frozenset({"/JavaScript", "/Launch", "/SubmitForm", "/ImportData", "/Rendition", "/Sound", "/Movie", "/GoToE"})
_DANGEROUS_ANNOTATIONS = frozenset({"/FileAttachment", "/RichMedia", "/Screen", "/Movie", "/Sound", "/3D"})


def _object(value):
    try:
        return value.get_object() if value is not None else None
    except Exception:
        return None


def _action_is_dangerous(action, depth: int = 0) -> bool:
    """True when this action, or one chained after it with /Next, runs code or a program."""
    action = _object(action)
    if depth > 12 or action is None:
        return False
    if isinstance(action, list):
        return any(_action_is_dangerous(item, depth + 1) for item in action)
    if not hasattr(action, "get"):
        return False
    if str(action.get("/S")) in _DANGEROUS_ACTIONS:
        return True
    return _action_is_dangerous(action.get("/Next"), depth + 1)


def _actions_dictionary_is_dangerous(additional) -> bool:
    additional = _object(additional)
    if additional is None or not hasattr(additional, "values"):
        return False
    return any(_action_is_dangerous(action) for action in additional.values())


def find_active_content(reader) -> str | None:
    """Return a plain reason when the PDF carries scripts, embedded files or program-launching actions."""
    try:
        root = _object(reader.trailer.get("/Root")) or {}
        names = _object(root.get("/Names")) or {}
        if names.get("/JavaScript") is not None:
            return ACTIVE_CONTENT_MESSAGE
        if names.get("/EmbeddedFiles") is not None:
            return ACTIVE_CONTENT_MESSAGE
        if _action_is_dangerous(root.get("/OpenAction")) or _actions_dictionary_is_dangerous(root.get("/AA")):
            return ACTIVE_CONTENT_MESSAGE
        acroform = _object(root.get("/AcroForm")) or {}
        if acroform.get("/XFA") is not None:
            return ACTIVE_CONTENT_MESSAGE
        for page in reader.pages:
            if _actions_dictionary_is_dangerous(page.get("/AA")):
                return ACTIVE_CONTENT_MESSAGE
            annotations = _object(page.get("/Annots")) or []
            for reference in annotations:
                annotation = _object(reference)
                if annotation is None or not hasattr(annotation, "get"):
                    continue
                if str(annotation.get("/Subtype")) in _DANGEROUS_ANNOTATIONS:
                    return ACTIVE_CONTENT_MESSAGE
                if _action_is_dangerous(annotation.get("/A")) or _actions_dictionary_is_dangerous(annotation.get("/AA")):
                    return ACTIVE_CONTENT_MESSAGE
    except Exception:
        # A file so odd that it cannot be inspected is not one to trust with an official stamp.
        return ACTIVE_CONTENT_MESSAGE
    return None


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
        problem = find_active_content(reader)
        if problem:
            return {"ok": False, "error": problem, "active_content": True}
        return {"ok": True, "pages": page_count}
    except Exception as exc:
        return {"ok": False, "error": f"PDF parse failed: {exc}"}


# Operators that put ink on the page: filling or stroking a path, showing text, an inline image.
_PAINTING_OPERATORS = re.compile(rb"(?<![\w/.])(?:f\*?|F|S|s|B\*?|b\*?|sh|Tj|TJ|BI)(?![\w])")


def _page_has_visible_content(page) -> bool:
    """True when the page shows text, a picture, drawn shapes or a non-link annotation.

    A page that is empty, or only sets up the drawing state, is blank. A page whose only
    marks are drawn in white cannot be told apart from content this way; that is accepted.
    """
    try:
        if (page.extract_text() or "").strip():
            return True
    except Exception:
        pass
    try:
        contents = page.get_contents()
        if contents is not None and _PAINTING_OPERATORS.search(contents.get_data()):
            return True
    except Exception:
        pass
    try:
        resources = page.get("/Resources")
        resources = resources.get_object() if resources is not None else {}
        xobjects = resources.get("/XObject")
        xobjects = xobjects.get_object() if xobjects is not None else {}
        for reference in xobjects.values():
            item = reference.get_object()
            kind = item.get("/Subtype")
            if kind == "/Image":
                return True
            if kind == "/Form" and _PAINTING_OPERATORS.search(item.get_data()):
                return True
    except Exception:
        pass
    try:
        annotations = page.get("/Annots")
        annotations = annotations.get_object() if annotations is not None else []
        for reference in annotations:
            if reference.get_object().get("/Subtype") != "/Link":
                return True
    except Exception:
        pass
    return False


def _pdf_is_blank(content: bytes) -> bool:
    """True only when the file parses and none of its pages shows anything."""
    import pypdf

    reader = pypdf.PdfReader(io.BytesIO(content), strict=False)
    return not any(_page_has_visible_content(page) for page in reader.pages)


def _pdf_blank_task(content: bytes) -> dict:  # pragma: no cover - runs in a worker process
    try:
        return {"ok": True, "blank": _pdf_is_blank(content)}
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
        import logging; logging.getLogger(__name__).exception("PDF sandbox unavailable: %s", e)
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
        ) from None
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("PDF sandbox worker failed: %s", e)
        _discard_pool(pool)
        raise HTTPException(
            status_code=400,
            detail="Failed to safely parse PDF file. It may be corrupt or encrypted.",
        ) from e

    if not result.get("ok"):
        error_msg = result.get("error", "Invalid PDF")
        if "maximum allowed pages" in error_msg:
            raise HTTPException(status_code=413, detail=error_msg)
        if result.get("active_content"):
            raise HTTPException(status_code=422, detail=error_msg)
        raise HTTPException(
            status_code=400,
            detail="Failed to safely parse PDF file. It may be corrupt or encrypted.",
        )


def pdf_is_blank(content: bytes) -> bool:
    """Whether every page of this PDF is blank. A file that cannot be read is NOT reported blank.

    Corrupt or unreadable files are refused by ``validate_pdf_content``; this answers one question only.
    """
    try:
        pool = _get_pool()
        result = pool.apply_async(_pdf_blank_task, (content,)).get(timeout=PDF_PARSE_TIMEOUT_SECONDS)
    except PoolTimeout:
        return False
    except Exception:
        try:
            return _pdf_is_blank(content)
        except Exception:
            return False
    return bool(result.get("ok") and result.get("blank"))


BLANK_PDF_MESSAGE = (
    "This PDF is blank: none of its pages shows any text, image or drawing. "
    "A blank document cannot be registered or stamped, because it would still verify as authentic. "
    "Upload the real certificate."
)


def require_visible_content(content: bytes) -> None:
    """Refuse a PDF whose pages are all blank, so an empty sheet can never be issued as a credential."""
    if pdf_is_blank(content):
        raise HTTPException(status_code=422, detail=BLANK_PDF_MESSAGE)


def _validate_inline(content: bytes) -> None:
    try:
        import pypdf
        reader = pypdf.PdfReader(io.BytesIO(content), strict=True)
        if len(reader.pages) > PDF_MAX_PAGES:
            raise HTTPException(status_code=413, detail=f"PDF exceeds maximum allowed pages ({PDF_MAX_PAGES}).")
        _ = reader.pages[0]
        problem = find_active_content(reader)
        if problem:
            raise HTTPException(status_code=422, detail=problem)
    except HTTPException:
        raise
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        raise HTTPException(status_code=400, detail="Failed to safely parse PDF file. It may be corrupt or encrypted.") from e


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
