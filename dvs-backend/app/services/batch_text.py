"""Read text from a batch of PDFs in one sandboxed process."""

from __future__ import annotations

import io
import multiprocessing
import queue as stdlib_queue
import tempfile
from pathlib import Path
from typing import Any

from app.services.batch_limits import BATCH_TEXT_CHAR_CAP, BATCH_TEXT_PAGE_CAP
from app.services.upload_validation import (
    PDF_MAX_PAGES,
    PDF_PARSE_TIMEOUT_SECONDS,
    PDF_SANDBOX_STARTUP_SECONDS,
    find_active_content,
)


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
        problem = find_active_content(reader)
        if problem:
            # Said now, while the file is read, rather than as a failure when the batch is registered.
            return {"ok": False, "pages": page_count, "text": "", "text_status": "unreadable", "reason": problem}
        parts: list[str] = []
        for page in reader.pages[:BATCH_TEXT_PAGE_CAP]:
            parts.append(page.extract_text() or "")
        text = "\n".join(parts)[:BATCH_TEXT_CHAR_CAP]
        status = "readable" if text.strip() else "no_text"
        return {"ok": True, "pages": page_count, "text": text, "text_status": status, "reason": ""}
    except Exception:
        return {"ok": False, "pages": 0, "text": "", "text_status": "unreadable", "reason": "This PDF could not be read."}


def _extract_worker(paths: list[str], result_queue: Any) -> None:  # pragma: no cover
    import pypdf  # noqa: F401 - loaded now, so the time it takes is "starting up", not time spent on the first file

    result_queue.put(("ready", None, None))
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


MAX_ROUNDS = 200  # restarts allowed in one batch: a hard ceiling so a fault can never loop forever


def _drive_rounds(
    count: int,
    make_round,
    on_tick=None,
    timeout: float = PDF_PARSE_TIMEOUT_SECONDS,
    max_rounds: int = MAX_ROUNDS,
    startup_timeout: float = PDF_SANDBOX_STARTUP_SECONDS,
) -> list[dict]:
    """Read ``count`` files through worker "rounds", restarting the worker after a file that hangs.

    ``make_round(positions)`` starts a worker for those file positions and returns an object with ``get(timeout)``
    (the next message, or ``queue.Empty`` when the worker has gone quiet) and ``stop()``. A worker first says
    "ready" once it has started; the first message gets the longer ``startup_timeout``, because starting a process
    is not reading a file. After that each file gets ``timeout``. When a worker goes quiet the file it was on is
    marked unreadable and a fresh worker carries on with the files after it, so one bad file costs one file, not
    everything that came after it. A worker that never says anything at all did not start: that is reported once
    and not retried.
    """
    results: list[dict] = [_unreadable() for _ in range(count)]
    remaining = list(range(count))
    for _ in range(max_rounds):
        if not remaining:
            break
        order = remaining
        worker = make_round(order)
        finished: set[int] = set()
        stuck: int | None = None
        heard = False
        try:
            while True:
                try:
                    kind, position, payload = worker.get(timeout if heard else startup_timeout)
                except stdlib_queue.Empty:
                    if heard:
                        stuck = next((p for p in range(len(order)) if p not in finished), None)
                    else:
                        for position_in_round in order:
                            results[position_in_round] = _unreadable("The PDF reader did not start. Try the upload again.")
                    break
                heard = True
                if kind == "ready":
                    continue
                if kind == "done":
                    break
                if isinstance(position, int) and 0 <= position < len(order) and isinstance(payload, dict):
                    results[order[position]] = payload
                    finished.add(position)
                    if on_tick is not None:
                        on_tick()
        finally:
            worker.stop()
        if stuck is None:
            break  # finished (or stopped without reading the rest): whatever is unread stays unreadable
        results[order[stuck]] = _unreadable("This PDF took too long to read.")
        remaining = [order[p] for p in range(len(order)) if p not in finished and p != stuck]
    return results


class _ProcessRound:
    """One real worker process reading the given files and reporting each result as it finishes."""

    def __init__(self, paths: list[str]) -> None:
        ctx = multiprocessing.get_context("spawn")
        self._queue: Any = ctx.Queue()
        self._process = ctx.Process(target=_extract_worker, args=(paths, self._queue), daemon=True)
        self._process.start()

    def get(self, timeout: float):
        return self._queue.get(timeout=timeout)

    def stop(self) -> None:
        try:
            if self._process.is_alive():
                self._process.kill()
            self._process.join(timeout=2)
        except Exception:
            pass


def extract_pdf_batch(blobs: list[bytes], on_tick=None) -> list[dict]:
    """Extract text for every PDF. One hung file does not stop the files after it."""
    if not blobs:
        return []
    temp_dir = tempfile.mkdtemp(prefix="dvs-batch-")
    paths: list[str] = []
    try:
        for index, blob in enumerate(blobs):
            path = str(Path(temp_dir) / f"{index}.pdf")
            Path(path).write_bytes(blob)
            paths.append(path)

        def make_round(positions: list[int]) -> _ProcessRound:
            return _ProcessRound([paths[i] for i in positions])

        try:
            # Start the first worker here so that "cannot start a process at all" falls back to reading inline.
            first = make_round(list(range(len(blobs))))
        except Exception:
            results = []
            for blob in blobs:
                results.append(_read_one_pdf(blob))
                if on_tick is not None:
                    on_tick()
            return results

        started = [first]

        def next_round(positions: list[int]):
            return started.pop() if started else make_round(positions)

        return _drive_rounds(len(blobs), next_round, on_tick)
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
