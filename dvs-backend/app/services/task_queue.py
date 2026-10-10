"""Background task execution helper for non-blocking asynchronous operations.

Provides a thread pool worker for offloading heavy tasks (bulk document processing,
large PDF stamping, email dispatch) from the main FastAPI event loop.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import TypeVar

logger = logging.getLogger(__name__)

T = TypeVar("T")

# Thread pool for offloading synchronous CPU-bound or blocking I/O tasks
_executor = ThreadPoolExecutor(max_workers=8, thread_name_prefix="dvs-bg-worker")


function_type = Callable[..., T]


def submit_background_task(fn: Callable[..., T], *args: object, **kwargs: object) -> None:
    """Submit a task to run asynchronously in the background thread pool."""
    def _wrapped() -> None:
        try:
            fn(*args, **kwargs)
        except Exception as exc:
            logger.exception("Background task failed: %s - error: %s", fn.__name__, exc)

    _executor.submit(_wrapped)


def shutdown_task_queue() -> None:
    """Gracefully shut down the background worker pool."""
    _executor.shutdown(wait=False, cancel_futures=True)
