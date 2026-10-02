"""
Small Redis cache for hot aggregate reads (stats / public lists).

Design goals:
- Cache tiny JSON blobs only (counts / short lists) — not full document rows
- Short TTLs so RAM stays low and staleness stays acceptable
- Explicit keys + invalidate helpers (no SCAN/KEYS)
"""
from __future__ import annotations

import json
import logging
from typing import Any

logger = logging.getLogger(__name__)

# Short TTLs: speed without holding large or stale dashboards in memory.
TTL_INSTITUTION_STATS = 20
TTL_ADMIN_STATS = 30
TTL_SECURITY_ALERTS = 30
TTL_AUDIT_CHAIN = 120
TTL_PUBLIC_STATS = 60
TTL_PUBLIC_INSTITUTIONS = 120


def _redis():
    try:
        from app.services.otp_service import _redis_client
        return _redis_client()
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        return None


def _get(key: str) -> Any | None:
    try:
        client = _redis()
        if client is None:
            return None
        raw = client.get(key)
        if raw:
            return json.loads(raw)
    except Exception as exc:
        logger.debug("stats_cache.get error: %s", exc)
    return None


def _set(key: str, value: Any, ttl: int) -> None:
    try:
        client = _redis()
        if client is None:
            return
        client.set(key, json.dumps(value, default=str), ex=ttl)
    except Exception as exc:
        logger.debug("stats_cache.set error: %s", exc)


def _delete(*keys: str) -> None:
    try:
        client = _redis()
        if client is None or not keys:
            return
        client.delete(*keys)
    except Exception as exc:
        logger.debug("stats_cache.delete error: %s", exc)


def institution_stats_key(institution_id: str) -> str:
    return f"dvs:stats:inst:{institution_id}"


def get_institution_stats(institution_id: str) -> dict | None:
    return _get(institution_stats_key(institution_id))


def set_institution_stats(institution_id: str, data: dict) -> None:
    _set(institution_stats_key(institution_id), data, TTL_INSTITUTION_STATS)


def invalidate_institution_stats(institution_id: str | None) -> None:
    if institution_id:
        _delete(institution_stats_key(str(institution_id)), "dvs:stats:admin", "dvs:stats:public")


def get_admin_stats() -> dict | None:
    return _get("dvs:stats:admin")


def set_admin_stats(data: dict) -> None:
    _set("dvs:stats:admin", data, TTL_ADMIN_STATS)


def invalidate_admin_stats() -> None:
    _delete("dvs:stats:admin", "dvs:stats:security-alerts", "dvs:stats:public")


def get_security_alerts() -> dict | None:
    return _get("dvs:stats:security-alerts")


def set_security_alerts(data: dict) -> None:
    _set("dvs:stats:security-alerts", data, TTL_SECURITY_ALERTS)


def get_audit_chain() -> dict | None:
    return _get("dvs:stats:audit-chain")


def set_audit_chain(data: dict) -> None:
    _set("dvs:stats:audit-chain", data, TTL_AUDIT_CHAIN)


def invalidate_audit_chain() -> None:
    _delete("dvs:stats:audit-chain", "dvs:stats:security-alerts")


def get_public_stats() -> dict | None:
    return _get("dvs:stats:public")


def set_public_stats(data: dict) -> None:
    _set("dvs:stats:public", data, TTL_PUBLIC_STATS)


def get_public_institutions() -> list | None:
    return _get("dvs:stats:public-institutions")


def set_public_institutions(data: list) -> None:
    _set("dvs:stats:public-institutions", data, TTL_PUBLIC_INSTITUTIONS)


def invalidate_public_institutions() -> None:
    _delete("dvs:stats:public-institutions", "dvs:stats:public", "dvs:stats:admin")
