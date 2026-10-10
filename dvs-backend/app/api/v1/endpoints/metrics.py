"""
Prometheus-format metrics endpoint.

R18: This endpoint exposes system-wide aggregates (DB pool, document counts,
verification counts). It must NOT be publicly accessible.

Authentication: requires a Bearer token matching METRICS_TOKEN from settings.
In production set METRICS_TOKEN to a strong random value and configure your
Prometheus scraper to send it. In development, if METRICS_TOKEN is empty the
endpoint is accessible without auth (to ease local setup).

Performance: aggregate DB counts are cached for CACHE_TTL_SECONDS to avoid
running a full table-scan on every scrape.
"""
import os
import time
import threading
from typing import Optional

import psutil
from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db, engine
from app.models.document import Document
from app.models.logs import VerificationLog

router = APIRouter()

START_TIME = time.time()
CACHE_TTL_SECONDS = 300  # 5 minutes — refresh aggregate counts at most once per scrape interval

# Thread-safe in-memory cache for expensive aggregate DB counts.
_cache_lock = threading.Lock()
_cached_counts: dict = {}
_cache_expires_at: float = 0.0


def _get_cached_counts(db: Session) -> dict:
    global _cache_expires_at, _cached_counts
    now = time.time()
    with _cache_lock:
        if now < _cache_expires_at:
            return dict(_cached_counts)
        # Cache expired — recompute.
        total_docs = db.query(Document).filter(Document.deleted_at.is_(None)).count()
        total_verifications = db.query(VerificationLog).count()
        _cached_counts = {
            "total_docs": total_docs,
            "total_verifications": total_verifications,
        }
        _cache_expires_at = now + CACHE_TTL_SECONDS
        return dict(_cached_counts)


def _check_metrics_auth(request: Request) -> Optional[Response]:
    """Return a 401 Response if the request does not present the correct token.

    Returns None when auth passes (token matches or METRICS_TOKEN is empty in
    development mode).
    """
    token = settings.METRICS_TOKEN
    if not token:
        # Development mode — no token configured, allow unrestricted access.
        return None

    auth_header = request.headers.get("Authorization", "")
    x_token = request.headers.get("X-Metrics-Token", "")
    bearer_token = ""
    if auth_header.lower().startswith("bearer "):
        bearer_token = auth_header[7:].strip()

    # Constant-time comparison to avoid timing oracle.
    import hmac as _hmac
    presented = bearer_token or x_token
    if not presented or not _hmac.compare_digest(presented.encode(), token.encode()):
        return Response(
            content="Unauthorized — provide Authorization: Bearer <METRICS_TOKEN>",
            status_code=401,
            media_type="text/plain",
        )
    return None


@router.get("", response_class=Response)
@router.get("/", response_class=Response)
def get_prometheus_metrics(
    request: Request,
    db: Session = Depends(get_db),
) -> Response:
    """
    Exposes Prometheus-formatted metrics for system health, DB connection pool,
    and DDVS business operations.

    R18: Requires Authorization: Bearer <METRICS_TOKEN> when METRICS_TOKEN is set.
    """
    auth_error = _check_metrics_auth(request)
    if auth_error is not None:
        return auth_error

    uptime = time.time() - START_TIME
    process = psutil.Process(os.getpid())
    memory_info = process.memory_info()

    # DB Pool metrics
    pool = engine.pool
    pool_size = pool.size() if hasattr(pool, "size") else 5
    checked_in = pool.checkedin() if hasattr(pool, "checkedin") else 0
    checked_out = pool.checkedout() if hasattr(pool, "checkedout") else 0

    # Business aggregates — cached to avoid per-scrape full table scans.
    counts = _get_cached_counts(db)
    total_docs = counts["total_docs"]
    total_verifications = counts["total_verifications"]

    metrics_lines = [
        "# HELP ddvs_up System operational status (1 = UP)",
        "# TYPE ddvs_up gauge",
        "ddvs_up 1",
        "",
        "# HELP ddvs_process_uptime_seconds Process uptime in seconds",
        "# TYPE ddvs_process_uptime_seconds counter",
        f"ddvs_process_uptime_seconds {uptime:.2f}",
        "",
        "# HELP ddvs_process_memory_bytes Memory usage in bytes",
        "# TYPE ddvs_process_memory_bytes gauge",
        f"ddvs_process_memory_bytes {memory_info.rss}",
        "",
        "# HELP ddvs_db_pool_size Database connection pool capacity",
        "# TYPE ddvs_db_pool_size gauge",
        f"ddvs_db_pool_size {pool_size}",
        "",
        "# HELP ddvs_db_checked_in_connections Checked-in database connections",
        "# TYPE ddvs_db_checked_in_connections gauge",
        f"ddvs_db_checked_in_connections {checked_in}",
        "",
        "# HELP ddvs_db_checked_out_connections Checked-out active database connections",
        "# TYPE ddvs_db_checked_out_connections gauge",
        f"ddvs_db_checked_out_connections {checked_out}",
        "",
        "# HELP ddvs_total_documents Total credentials registered in DDVS",
        "# TYPE ddvs_total_documents counter",
        f"ddvs_total_documents {total_docs}",
        "",
        "# HELP ddvs_total_verifications Total verification requests processed",
        "# TYPE ddvs_total_verifications counter",
        f"ddvs_total_verifications {total_verifications}",
        "",
    ]

    return Response(content="\n".join(metrics_lines), media_type="text/plain; version=0.0.4")
