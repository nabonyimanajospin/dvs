"""Read and write the platform's own remembered facts (see models.system_setting)."""
from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.system_setting import SystemSetting

MAINTENANCE = "maintenance"
BACKUP = "backup"
WATCHDOG = "watchdog"


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def get_setting(db: Session, key: str, default: dict | None = None) -> dict:
    row = db.get(SystemSetting, key)
    return dict(row.value) if row and row.value else dict(default or {})


def set_setting(db: Session, key: str, value: dict, user_id: UUID | None = None) -> None:
    """Save a value (the caller commits)."""
    row = db.get(SystemSetting, key)
    if row is None:
        db.add(SystemSetting(key=key, value=value, updated_at=_now(), updated_by=user_id))
    else:
        row.value = value
        row.updated_at = _now()
        row.updated_by = user_id
