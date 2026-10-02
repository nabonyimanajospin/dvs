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


def issue_refresh_token(db: Session, user_id: UUID, family_id: UUID | None = None, fingerprint: str | None = None) -> str:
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
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        db.rollback()
        raise
    return create_refresh_token(str(user_id), jti=str(session_id), fingerprint=fingerprint)


def revoke_family(db: Session, family_id: UUID) -> None:
    now = _now()
    db.query(RefreshSession).filter(
        RefreshSession.family_id == family_id,
        RefreshSession.revoked_at.is_(None),
    ).update({RefreshSession.revoked_at: now}, synchronize_session=False)
    try:
        db.commit()
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        db.rollback()
        raise


def revoke_user_sessions(db: Session, user_id: UUID, *, commit: bool = True) -> None:
    now = _now()
    db.query(RefreshSession).filter(
        RefreshSession.user_id == user_id,
        RefreshSession.revoked_at.is_(None),
    ).update({RefreshSession.revoked_at: now}, synchronize_session=False)
    if not commit:
        return
    try:
        db.commit()
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        db.rollback()
        raise


def revoke_presented_refresh(db: Session, jti: str | None) -> None:
    if not jti:
        return
    try:
        session_id = UUID(jti)
    except ValueError:
        return
    row = _as_session(db.query(RefreshSession).filter(RefreshSession.id == session_id).first())
    if row:
        revoke_family(db, row.family_id)


def rotate_refresh_token(db: Session, user_id: UUID, jti: str | None, fingerprint: str | None = None) -> str:
    """
    Rotate a refresh token.

    - Missing, malformed, or unregistered JWT: reject; require a new login.
    - Active row: revoke it and issue a child in the same family.
    - Already-revoked row: reuse — revoke the whole family and raise.
    """
    if not jti:
        raise ValueError("refresh_invalid")

    try:
        session_id = UUID(jti)
    except (ValueError, TypeError, AttributeError):
        raise ValueError("refresh_invalid")

    # Serialize rotations of the same token until revocation and child insertion commit.
    row = _as_session(db.query(RefreshSession).filter(RefreshSession.id == session_id).with_for_update().first())
    if row is None:
        raise ValueError("refresh_invalid")

    if row.user_id != user_id:
        raise ValueError("refresh_reuse")

    if row.revoked_at is not None:
        revoke_family(db, row.family_id)
        raise ValueError("refresh_reuse")

    if row.expires_at and row.expires_at < _now():
        revoke_family(db, row.family_id)
        raise ValueError("refresh_expired")

    row.revoked_at = _now()
    # issue_refresh_token commits both changes in one transaction.
    return issue_refresh_token(db, user_id, family_id=row.family_id, fingerprint=fingerprint)
