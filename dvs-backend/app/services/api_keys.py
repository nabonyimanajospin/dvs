"""Verifier access keys: make one, recognise one, retire one."""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models.api_key import ApiKey

KEY_PREFIX = "ddvs_"
MAX_ACTIVE_KEYS = 50
PER_KEY_REQUESTS_PER_MINUTE = 600


class KeyError_(ValueError):
    """The request cannot be accepted; the message is meant to be shown to the person."""


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def create_key(db: Session, name: str, created_by: UUID | None) -> tuple[ApiKey, str]:
    """Returns the saved row and the key itself, which exists nowhere else and cannot be shown again."""
    clean = " ".join((name or "").split())
    if not clean:
        raise KeyError_("Give the key a name, for example the organisation that will use it.")
    if len(clean) > 80:
        raise KeyError_("Keep the name under 80 characters.")
    active = db.query(ApiKey).filter(ApiKey.revoked_at.is_(None)).count()
    if active >= MAX_ACTIVE_KEYS:
        raise KeyError_(f"There are already {MAX_ACTIVE_KEYS} active keys. Revoke one that is no longer used first.")
    key = KEY_PREFIX + secrets.token_urlsafe(32)
    row = ApiKey(name=clean, prefix=key[: len(KEY_PREFIX) + 6], key_hash=hash_key(key), created_by=created_by)
    db.add(row)
    db.flush()
    return row, key


def authenticate(db: Session, presented: str | None) -> ApiKey | None:
    """The live key this string belongs to, or None. A revoked or unknown key is simply not recognised."""
    if not presented or not presented.startswith(KEY_PREFIX) or len(presented) > 200:
        return None
    return db.query(ApiKey).filter(ApiKey.key_hash == hash_key(presented), ApiKey.revoked_at.is_(None)).first()


def record_use(db: Session, key: ApiKey) -> None:
    """Count the use without a read-modify-write, so busy parallel requests cannot lose counts."""
    db.execute(update(ApiKey).where(ApiKey.id == key.id).values(uses=ApiKey.uses + 1, last_used_at=_now()))


def revoke(db: Session, key_id: UUID) -> ApiKey | None:
    row = db.get(ApiKey, key_id)
    if row is None:
        return None
    if row.revoked_at is None:
        row.revoked_at = _now()
    return row
