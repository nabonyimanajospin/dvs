"""Temporary institution_admin delegation granted by the primary admin."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.enums import UserRole
from app.models.role_delegation import RoleDelegation
from app.models.user import User
from app.services.audit import write_audit_log

MAX_DELEGATION_DAYS = 30


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _active_user(db: Session, user_id: UUID, institution_id: UUID) -> User:
    user = (
        db.query(User)
        .filter(
            User.id == user_id,
            User.institution_id == institution_id,
            User.deleted_at.is_(None),
        )
        .first()
    )
    if not user or not user.is_active:
        raise HTTPException(status_code=404, detail="User not found in your institution")
    return user


def grant_admin_delegation(
    db: Session,
    *,
    actor: User,
    grantee_user_id: UUID,
    expires_at: datetime,
) -> RoleDelegation:
    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="Institution required")
    if not getattr(actor, "is_primary_admin", False):
        raise HTTPException(status_code=403, detail="Only the primary administrator can grant temporary admin access")
    if actor.role != UserRole.institution_admin:
        raise HTTPException(status_code=403, detail="Only the primary administrator can grant temporary admin access")

    grantee = _active_user(db, grantee_user_id, actor.institution_id)
    if grantee.id == actor.id:
        raise HTTPException(status_code=400, detail="Cannot delegate to yourself")
    if grantee.role not in {UserRole.registrar, UserRole.auditor}:
        raise HTTPException(status_code=400, detail="Temporary admin access can only be granted to registrars or auditors")

    expires = expires_at.astimezone(timezone.utc).replace(tzinfo=None) if expires_at.tzinfo else expires_at
    now = _now()
    if expires <= now:
        raise HTTPException(status_code=400, detail="Expiry must be in the future")
    if expires > now + timedelta(days=MAX_DELEGATION_DAYS):
        raise HTTPException(status_code=400, detail=f"Delegation cannot exceed {MAX_DELEGATION_DAYS} days")

    # Revoke any current active grants for this grantee in the institution.
    db.query(RoleDelegation).filter(
        RoleDelegation.grantee_user_id == grantee.id,
        RoleDelegation.institution_id == actor.institution_id,
        RoleDelegation.revoked_at.is_(None),
        RoleDelegation.expires_at > now,
    ).update({RoleDelegation.revoked_at: now}, synchronize_session=False)

    row = RoleDelegation(
        id=uuid4(),
        institution_id=actor.institution_id,
        grantor_user_id=actor.id,
        grantee_user_id=grantee.id,
        expires_at=expires,
    )
    db.add(row)
    write_audit_log(
        db,
        action="user.delegation_granted",
        target_type="user",
        target_id=grantee.email,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={
            "grantee_user_id": str(grantee.id),
            "expires_at": expires.isoformat(),
            "delegation_id": str(row.id),
        },
    )
    db.commit()
    db.refresh(row)
    return row


def revoke_admin_delegation(db: Session, *, actor: User, delegation_id: UUID) -> RoleDelegation:
    if not actor.institution_id or not getattr(actor, "is_primary_admin", False):
        raise HTTPException(status_code=403, detail="Only the primary administrator can revoke temporary admin access")

    row = (
        db.query(RoleDelegation)
        .filter(
            RoleDelegation.id == delegation_id,
            RoleDelegation.institution_id == actor.institution_id,
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Delegation not found")
    if row.revoked_at is not None:
        raise HTTPException(status_code=400, detail="Delegation already revoked")

    row.revoked_at = _now()
    grantee = db.query(User).filter(User.id == row.grantee_user_id).first()
    write_audit_log(
        db,
        action="user.delegation_revoked",
        target_type="user",
        target_id=grantee.email if grantee else str(row.grantee_user_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"delegation_id": str(row.id), "grantee_user_id": str(row.grantee_user_id)},
    )
    db.commit()
    db.refresh(row)
    return row


def list_institution_delegations(db: Session, institution_id: UUID) -> list[RoleDelegation]:
    return (
        db.query(RoleDelegation)
        .filter(RoleDelegation.institution_id == institution_id)
        .order_by(RoleDelegation.created_at.desc())
        .limit(100)
        .all()
    )


def expire_due_delegations(db: Session) -> int:
    """Mark stale active rows as revoked so lists stay accurate (auth also checks expires_at)."""
    now = _now()
    rows = (
        db.query(RoleDelegation)
        .filter(RoleDelegation.revoked_at.is_(None), RoleDelegation.expires_at <= now)
        .all()
    )
    for row in rows:
        row.revoked_at = now
        write_audit_log(
            db,
            action="user.delegation_expired",
            target_type="user",
            target_id=str(row.grantee_user_id),
            actor_user_id=None,
            actor_role="system",
            metadata={"delegation_id": str(row.id), "grantor_user_id": str(row.grantor_user_id)},
        )
    return len(rows)
