"""Refresh-token families: rotate on use, revoke the family on reuse."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from sqlalchemy import func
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


def issue_refresh_token(
    db: Session,
    user_id: UUID,
    family_id: UUID | None = None,
    fingerprint: str | None = None,
    user_agent: str | None = None,
    ip_address: str | None = None,
) -> str:
    session_id = uuid4()
    family = family_id or uuid4()
    db.add(
        RefreshSession(
            id=session_id,
            user_id=user_id,
            family_id=family,
            expires_at=_expires_at(),
            revoked_at=None,
            user_agent=user_agent[:300] if user_agent else None,
            ip_address=ip_address[:45] if ip_address else None,
        )
    )
    try:
        db.commit()
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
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
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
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
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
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


def rotate_refresh_token(
    db: Session,
    user_id: UUID,
    jti: str | None,
    fingerprint: str | None = None,
    user_agent: str | None = None,
    ip_address: str | None = None,
) -> str:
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
        raise ValueError("refresh_invalid") from None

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
    return issue_refresh_token(
        db,
        user_id,
        family_id=row.family_id,
        fingerprint=fingerprint,
        # The same device carries on; keep what the sign-in recorded when this request does not say.
        user_agent=user_agent or row.user_agent,
        ip_address=ip_address or row.ip_address,
    )


def describe_device(user_agent: str | None) -> str:
    """A short label such as "Chrome on Windows"; "Unknown device" when there is nothing to go on."""
    ua = user_agent or ""
    if not ua:
        return "Unknown device"
    browsers = (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"), ("Safari/", "Safari"))
    systems = (("Android", "Android"), ("iPhone", "iPhone"), ("iPad", "iPad"), ("Windows", "Windows"), ("Mac OS X", "Mac"), ("Linux", "Linux"))
    browser = next((name for marker, name in browsers if marker in ua), "Browser")
    system = next((name for marker, name in systems if marker in ua), None)
    return f"{browser} on {system}" if system else browser


def family_of_session(db: Session, jti: str | None) -> UUID | None:
    """The sign-in (family) a presented refresh token belongs to."""
    if not jti:
        return None
    try:
        session_id = UUID(jti)
    except ValueError:
        return None
    row = _as_session(db.query(RefreshSession).filter(RefreshSession.id == session_id).first())
    return row.family_id if row else None


def list_active_sessions(db: Session, user_id: UUID, current_family_id: UUID | None) -> list[dict]:
    """One entry per signed-in device: a family with a live token, most recently active first."""
    live = (
        db.query(RefreshSession)
        .filter(RefreshSession.user_id == user_id, RefreshSession.revoked_at.is_(None), RefreshSession.expires_at > _now())
        .order_by(RefreshSession.created_at.desc())
        .all()
    )
    entries = []
    for row in live:
        started = db.query(func.min(RefreshSession.created_at)).filter(RefreshSession.family_id == row.family_id).scalar()
        entries.append(
            {
                "id": str(row.family_id),
                "device": describe_device(row.user_agent),
                "ip_address": row.ip_address,
                "signed_in_at": started or row.created_at,
                "last_active_at": row.created_at,
                "current": current_family_id is not None and row.family_id == current_family_id,
            }
        )
    return entries


def revoke_one_session(db: Session, user_id: UUID, family_id: UUID) -> bool:
    """End one of the person's own sessions. False when they have no such live session."""
    owned = (
        db.query(RefreshSession.id)
        .filter(RefreshSession.user_id == user_id, RefreshSession.family_id == family_id, RefreshSession.revoked_at.is_(None))
        .first()
    )
    if owned is None:
        return False
    revoke_family(db, family_id)
    return True


def revoke_other_sessions(db: Session, user_id: UUID, keep_family_id: UUID | None) -> int:
    """End every session except the one in use. Returns how many devices were signed out."""
    query = db.query(RefreshSession.family_id).filter(RefreshSession.user_id == user_id, RefreshSession.revoked_at.is_(None))
    if keep_family_id is not None:
        query = query.filter(RefreshSession.family_id != keep_family_id)
    families = {family_id for (family_id,) in query.all()}
    for family_id in families:
        revoke_family(db, family_id)
    return len(families)
