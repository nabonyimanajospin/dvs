"""Is each part the system depends on actually working right now?

Used by the readiness endpoint (what a load balancer and an uptime monitor ask) and by the watchdog (which alerts a
person when something stops working).
"""
from __future__ import annotations

import logging
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import settings
from app.core.database import SessionLocal

logger = logging.getLogger(__name__)

HEALTHY = {"ok", "not_configured"}


def collect_checks() -> dict[str, str]:
    """"ok", "error" or "not_configured" for the database, file storage, object store and Redis."""
    checks: dict[str, str] = {"app": "ok"}
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except SQLAlchemyError:
        checks["database"] = "error"
    finally:
        db.close()

    checks["storage"] = "ok" if Path(settings.UPLOAD_DIR).exists() else "error"
    if settings.MINIO_ENDPOINT:
        # Really talk to the object store (write, read back, delete a tiny file), so a wrong endpoint, key or
        # bucket shows up here at start-up instead of at the first upload.
        try:
            from app.services.storage import storage

            probe_key = "health/readiness-probe"
            store = storage()
            store.save(probe_key, b"ok")
            if store.read(probe_key) != b"ok":
                raise RuntimeError("the object store returned different data than was written")
            store.delete(probe_key)
            checks["object_store"] = "ok"
        except Exception:
            logger.exception("Object store readiness check failed")
            checks["object_store"] = "error"
    else:
        checks["object_store"] = "not_configured"
    if settings.REDIS_URL:
        try:
            import redis as redis_lib

            client = redis_lib.Redis.from_url(settings.REDIS_URL, socket_connect_timeout=0.5, socket_timeout=0.5)
            client.ping()
            checks["redis"] = "ok"
        except Exception:
            logger.exception("Redis readiness check failed")
            checks["redis"] = "error"
    else:
        checks["redis"] = "not_configured"
    return checks


def overall_status(checks: dict[str, str]) -> str:
    return "ok" if all(value in HEALTHY for value in checks.values()) else "degraded"
