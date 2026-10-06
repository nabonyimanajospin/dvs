"""Effective role + active delegation context for authz and audit tagging."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models.enums import UserRole
from app.models.role_delegation import RoleDelegation
from app.models.user import User

# Stored on Session.info so it survives FastAPI sync Depends→endpoint thread hops
# (contextvars do not). Cleared when the session is closed at request end.
_DELEGATION_AUDIT_KEY = "delegation_audit_metadata"


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def get_active_delegation(db: Session, user: User) -> RoleDelegation | None:
    """Return the grantee's live delegation, or None.

    Authorization-sensitive, so it fails closed: elevation is only ever granted for a
    genuine ``RoleDelegation`` row. Anything else (no institution, an unusable session,
    or a lookup that returns something that is not a ``RoleDelegation``) means "no
    delegation" and the user keeps their own role.
    """
    institution_id = getattr(user, "institution_id", None)
    if not institution_id:
        return None
    if getattr(user, "role", None) == UserRole.institution_admin:
        return None
    if not callable(getattr(db, "query", None)):
        return None
    row = (
        db.query(RoleDelegation)
        .filter(
            RoleDelegation.grantee_user_id == user.id,
            RoleDelegation.institution_id == institution_id,
            RoleDelegation.revoked_at.is_(None),
            RoleDelegation.expires_at > _now(),
        )
        .order_by(RoleDelegation.expires_at.desc())
        .first()
    )
    return row if isinstance(row, RoleDelegation) else None


def bind_delegation_context(db: Session, user: User) -> RoleDelegation | None:
    """Attach active delegation to the DB session for audit metadata merges."""
    delegation = get_active_delegation(db, user)
    if delegation:
        db.info[_DELEGATION_AUDIT_KEY] = {
            "acting_as_delegate_of": str(delegation.grantor_user_id),
            "delegation_id": str(delegation.id),
        }
    else:
        db.info[_DELEGATION_AUDIT_KEY] = None
    return delegation


def get_delegation_audit_metadata(db: Session | None = None) -> dict | None:
    if db is None:
        return None
    meta = db.info.get(_DELEGATION_AUDIT_KEY)
    return meta if isinstance(meta, dict) else None


def get_effective_role(db: Session, user: User) -> UserRole:
    if get_active_delegation(db, user):
        return UserRole.institution_admin
    return user.role


def clear_delegation_context(db: Session | None = None) -> None:
    if db is not None:
        db.info[_DELEGATION_AUDIT_KEY] = None
