"""Refresh-token families: rotate on use, revoke the family on reuse."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import create_refresh_token
from app.models.refresh_session import RefreshSession


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _expires_at() -> datetime:
    return _now() + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)


def _as_session(row: object | None) -> RefreshSession | None:
    if row is None:
        return None
    if not hasattr(row, "family_id") or not hasattr(row, "revoked_at"):
        return None
    return row  # type: ignore[return-value]


def issue_refresh_token(db: Session, user_id: UUID, family_id: UUID | None = None) -> str:
    session_id = uuid4()
    family = family_id or uuid4()
    db.add(
        RefreshSession(
            id=session_id,
            user_id=user_id,
            family_id=family,
            expires_at=_expires_at(),
            revoked_at=None,
        )
    )
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return create_refresh_token(str(user_id), jti=str(session_id))


def revoke_family(db: Session, family_id: UUID) -> None:
    now = _now()
    db.query(RefreshSession).filter(
        RefreshSession.family_id == family_id,
        RefreshSession.revoked_at.is_(None),
    ).update({RefreshSession.revoked_at: now}, synchronize_session=False)
    try:
        db.commit()
    except Exception:
        db.rollback()


def revoke_user_sessions(db: Session, user_id: UUID) -> None:
    now = _now()
    db.query(RefreshSession).filter(
        RefreshSession.user_id == user_id,
        RefreshSession.revoked_at.is_(None),
    ).update({RefreshSession.revoked_at: now}, synchronize_session=False)
    try:
        db.commit()
    except Exception:
        db.rollback()


def revoke_presented_refresh(db: Session, jti: str | None) -> None:
    if not jti:
        return
    try:
        session_id = UUID(jti)
    except ValueError:
        return
    row = _as_session(db.query(RefreshSession).filter(RefreshSession.id == session_id).first())
    if row and row.revoked_at is None:
        revoke_family(db, row.family_id)


def rotate_refresh_token(db: Session, user_id: UUID, jti: str | None) -> str:
    """
    Rotate a refresh token.

    - Missing/legacy JWT (no jti or no row): issue a new family (upgrade path).
    - Active row: revoke it and issue a child in the same family.
    - Already-revoked row: reuse — revoke the whole family and raise.
    """
    if not jti:
        return issue_refresh_token(db, user_id)

    try:
        session_id = UUID(jti)
    except ValueError:
        return issue_refresh_token(db, user_id)

    row = _as_session(db.query(RefreshSession).filter(RefreshSession.id == session_id).first())
    if row is None:
        return issue_refresh_token(db, user_id)

    if row.user_id != user_id:
        raise ValueError("refresh_reuse")

    if row.revoked_at is not None:
        revoke_family(db, row.family_id)
        raise ValueError("refresh_reuse")

    if row.expires_at and row.expires_at < _now():
        revoke_family(db, row.family_id)
        raise ValueError("refresh_expired")

    row.revoked_at = _now()
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return issue_refresh_token(db, user_id, family_id=row.family_id)
