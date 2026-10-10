"""Read text from a batch of PDFs in one sandboxed process."""

from __future__ import annotations

import io
import multiprocessing
import queue as stdlib_queue
import tempfile
from pathlib import Path
from typing import Any

from app.services.batch_limits import BATCH_TEXT_CHAR_CAP, BATCH_TEXT_PAGE_CAP
from app.services.upload_validation import PDF_MAX_PAGES, PDF_PARSE_TIMEOUT_SECONDS


def _read_one_pdf(blob: bytes) -> dict:
    if not blob.startswith(b"%PDF"):
        return {"ok": False, "pages": 0, "text": "", "text_status": "unreadable", "reason": "Not a PDF."}
    try:
        import pypdf

        reader = pypdf.PdfReader(io.BytesIO(blob), strict=False)
        page_count = len(reader.pages)
        if page_count > PDF_MAX_PAGES:
            return {
                "ok": False,
                "pages": page_count,
                "text": "",
                "text_status": "unreadable",
                "reason": "This PDF has too many pages.",
            }
        parts: list[str] = []
        for page in reader.pages[:BATCH_TEXT_PAGE_CAP]:
            parts.append(page.extract_text() or "")
        text = "\n".join(parts)[:BATCH_TEXT_CHAR_CAP]
        status = "readable" if text.strip() else "no_text"
        return {"ok": True, "pages": page_count, "text": text, "text_status": status, "reason": ""}
    except Exception:
        return {"ok": False, "pages": 0, "text": "", "text_status": "unreadable", "reason": "This PDF could not be read."}


def _extract_worker(paths: list[str], result_queue: Any) -> None:  # pragma: no cover
    for index, path in enumerate(paths):
        try:
            blob = Path(path).read_bytes()
            result_queue.put(("item", index, _read_one_pdf(blob)))
        except Exception:
            result_queue.put(
                ("item", index, {"ok": False, "pages": 0, "text": "", "text_status": "unreadable", "reason": "This PDF could not be read."})
            )
    result_queue.put(("done", None, None))


def _unreadable(reason: str = "This PDF could not be read.") -> dict:
    return {"ok": False, "pages": 0, "text": "", "text_status": "unreadable", "reason": reason}


def extract_pdf_batch(blobs: list[bytes], on_tick=None) -> list[dict]:
    """Extract text for every PDF. One hung file does not crash the batch."""
    if not blobs:
        return []
    results: list[dict] = [_unreadable() for _ in blobs]

    def _tick() -> None:
        if on_tick is not None:
            on_tick()
    temp_dir = tempfile.mkdtemp(prefix="dvs-batch-")
    paths: list[str] = []
    try:
        for index, blob in enumerate(blobs):
            path = str(Path(temp_dir) / f"{index}.pdf")
            Path(path).write_bytes(blob)
            paths.append(path)
        try:
            ctx = multiprocessing.get_context("spawn")
            result_queue: Any = ctx.Queue()
            worker = ctx.Process(target=_extract_worker, args=(paths, result_queue), daemon=True)
            worker.start()
        except Exception:
            results = []
            for blob in blobs:
                results.append(_read_one_pdf(blob))
                _tick()
            return results
        try:
            while True:
                try:
                    kind, index, payload = result_queue.get(timeout=PDF_PARSE_TIMEOUT_SECONDS)
                except stdlib_queue.Empty:
                    worker.kill()
                    break
                if kind == "done":
                    break
                if isinstance(index, int) and 0 <= index < len(results) and isinstance(payload, dict):
                    results[index] = payload
                    _tick()
        finally:
            if worker.is_alive():
                worker.kill()
            worker.join(timeout=2)
    finally:
        for path in paths:
            try:
                Path(path).unlink(missing_ok=True)
            except OSError:
                pass
        try:
            Path(temp_dir).rmdir()
        except OSError:
            pass
    return results
