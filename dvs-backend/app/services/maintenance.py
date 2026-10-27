"""Maintenance mode: while it is on, institutions and holders can look but not change anything.

Public verification, sign-in, the administrator console and payment webhooks keep working, so the platform can be
updated or a backup restored without taking verification offline.
"""
from __future__ import annotations

import logging
import threading
import time
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.services import system_settings as store

logger = logging.getLogger(__name__)

DEFAULT_MESSAGE = (
    "DDVS is being updated and is read-only for a short while. Checking documents still works. "
    "Please try again in a few minutes."
)
MAX_MESSAGE_LENGTH = 300
CACHE_SECONDS = 5

# Everything under these (changes only) is paused. Reading, signing in and /admin stay open.
PAUSED_PREFIXES = ("/documents", "/batches", "/templates", "/students", "/institutions", "/student-portal", "/report-schedules")

_lock = threading.Lock()
_cache: dict = {"at": 0.0, "state": {"enabled": False, "message": ""}}


def _normalise(raw: dict) -> dict:
    return {"enabled": bool(raw.get("enabled")), "message": (raw.get("message") or "").strip()[:MAX_MESSAGE_LENGTH], "since": raw.get("since")}


def get_state() -> dict:
    """Current state, cached for a few seconds so the check costs nothing on a normal request. Fails open."""
    now = time.monotonic()
    with _lock:
        if now - _cache["at"] < CACHE_SECONDS:
            return dict(_cache["state"])
    try:
        db = SessionLocal()
        try:
            state = _normalise(store.get_setting(db, store.MAINTENANCE))
        finally:
            db.close()
    except Exception:
        logger.exception("Could not read maintenance mode; treating it as off")
        state = {"enabled": False, "message": "", "since": None}
    with _lock:
        _cache.update(at=now, state=state)
    return dict(state)


def set_state(db: Session, enabled: bool, message: str, user_id: UUID | None) -> dict:
    """Save and apply at once on this instance (the caller commits). Other instances follow within seconds."""
    from datetime import datetime, timezone

    state = _normalise({"enabled": enabled, "message": message, "since": datetime.now(timezone.utc).isoformat() if enabled else None})
    store.set_setting(db, store.MAINTENANCE, state, user_id)
    with _lock:
        _cache.update(at=time.monotonic(), state=state)
    return state


def reset_cache() -> None:
    with _lock:
        _cache.update(at=0.0, state={"enabled": False, "message": "", "since": None})


def is_paused(method: str, path_below_api_prefix: str) -> bool:
    """Would this request change data that maintenance mode protects?"""
    if method in ("GET", "HEAD", "OPTIONS"):
        return False
    return any(path_below_api_prefix == prefix or path_below_api_prefix.startswith(prefix + "/") for prefix in PAUSED_PREFIXES)


def public_message(state: dict) -> str:
    return state.get("message") or DEFAULT_MESSAGE
