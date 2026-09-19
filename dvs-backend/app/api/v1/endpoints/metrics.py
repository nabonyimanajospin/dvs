import os
import time
import psutil
from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.core.database import get_db, engine
from app.models.document import Document
from app.models.logs import VerificationLog

router = APIRouter()

START_TIME = time.time()

@router.get("", response_class=Response)
@router.get("/", response_class=Response)
def get_prometheus_metrics(db: Session = Depends(get_db)) -> Response:
    """
    Exposes Prometheus-formatted metrics for system health, DB connection pool,
    and DDVS business operations.
    """
    uptime = time.time() - START_TIME
    process = psutil.Process(os.getpid())
    memory_info = process.memory_info()
    
    # DB Pool metrics
    pool = engine.pool
    pool_size = pool.size() if hasattr(pool, "size") else 5
    checked_in = pool.checkedin() if hasattr(pool, "checkedin") else 0
    checked_out = pool.checkedout() if hasattr(pool, "checkedout") else 0
    
    # Business aggregates
    total_docs = db.query(Document).count()
    total_verifications = db.query(VerificationLog).count()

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
        ""
    ]

    return Response(content="\n".join(metrics_lines), media_type="text/plain; version=0.0.4")
