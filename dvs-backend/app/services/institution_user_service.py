"""Institution-scoped staff user lifecycle (create / role / soft-delete)."""
from __future__ import annotations

import logging
import secrets
import string
from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.enums import UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.email_service import send_new_user_welcome
from app.services.stats_cache import invalidate_admin_stats

logger = logging.getLogger(__name__)

STAFF_CREATE_ROLES = {UserRole.registrar, UserRole.auditor}
STAFF_ROLE_TARGETS = {UserRole.registrar, UserRole.auditor, UserRole.institution_admin}


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _temp_password(length: int = 12) -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(length))


def _deliver_temp_password(*, to_email: str, institution_name: str, role: str, temp_password: str) -> bool:
    """Email a temporary password and say whether it actually went out.

    This used to run in a background thread, so a failed send was only logged while the admin was told the
    password had been emailed. Sending inside the request lets the admin know and try again.
    """
    try:
        return send_new_user_welcome(
            to_email=to_email, institution_name=institution_name, role=role, temp_password=temp_password,
        ) is not False  # False means no mail server is set up, so nothing went out
    except Exception as exc:
        logger.error("Failed to send temporary password email to %s: %s", to_email, exc)
        return False


def _active_institution_user(db: Session, user_id: UUID, institution_id: UUID) -> User:
    target = (
        db.query(User)
        .filter(
            User.id == user_id,
            User.institution_id == institution_id,
            User.deleted_at.is_(None),
        )
        .first()
    )
    if not target:
        raise HTTPException(status_code=404, detail="User not found in your institution")
    return target


def create_institution_staff_user(
    db: Session,
    *,
    actor: User,
    email: str,
    role: UserRole,
) -> tuple[User, bool]:
    """Institution admin creates registrar/auditor only (admins remain super-admin-only).

    Returns the new user and whether the temporary-password email was sent."""
    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="Institution required")
    if role not in STAFF_CREATE_ROLES:
        raise HTTPException(
            status_code=400,
            detail="Institution admins can only create registrar or auditor accounts",
        )

    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    normalized_email = email.lower().strip()
    existing = db.query(User).filter(User.email == normalized_email).first()
    if existing:
        raise HTTPException(status_code=409, detail="Email already in use")

    temp = _temp_password()
    user = User(
        institution_id=actor.institution_id,
        email=normalized_email,
        password_hash=hash_password(temp),
        role=role,
        is_active=True,
        password_changed_at=None,
        must_change_password=True,
        is_primary_admin=False,
    )
    db.add(user)
    write_audit_log(
        db,
        action="user.create",
        target_type="user",
        target_id=normalized_email,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"institution_id": str(actor.institution_id), "role": role.value, "source": "institution"},
    )
    db.commit()
    db.refresh(user)
    invalidate_admin_stats()  # active-user count changed

    email_sent = _deliver_temp_password(
        to_email=normalized_email, institution_name=inst.name, role=role.value, temp_password=temp,
    )
    return user, email_sent


def reset_staff_password(db: Session, *, actor: User, user_id: UUID) -> tuple[User, bool]:
    """An institution admin gives a colleague a new temporary password.

    Everything the person had open is ended, as for a super-admin reset: sessions are revoked and the cut-off
    time is set so tokens issued before the reset stop working. The primary administrator is the one account
    colleagues cannot reset; that stays with a super admin.
    """
    from app.models.refresh_session import RefreshSession
    from app.models.support import PasswordResetToken

    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="Institution required")
    target = _active_institution_user(db, user_id, actor.institution_id)
    if target.id == actor.id:
        raise HTTPException(status_code=400, detail="Use the Change Password page to update your own password")
    if getattr(target, "is_primary_admin", False):
        raise HTTPException(
            status_code=403,
            detail="Only a super admin can reset the primary administrator's password",
        )

    now = _now()
    temp = _temp_password()
    target.password_hash = hash_password(temp)
    target.password_changed_at = now
    target.must_change_password = True
    db.query(RefreshSession).filter(
        RefreshSession.user_id == target.id, RefreshSession.revoked_at.is_(None),
    ).update({RefreshSession.revoked_at: now}, synchronize_session=False)
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == target.id, PasswordResetToken.used_at.is_(None),
    ).update({PasswordResetToken.used_at: now}, synchronize_session=False)
    write_audit_log(
        db,
        action="user.password_reset",
        target_type="user",
        target_id=target.email,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
    )
    db.commit()

    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    email_sent = _deliver_temp_password(
        to_email=target.email,
        institution_name=inst.name if inst else "your institution",
        role=target.role.value,
        temp_password=temp,
    )
    return target, email_sent


def change_institution_user_role(
    db: Session,
    *,
    actor: User,
    user_id: UUID,
    new_role: UserRole,
    allow_primary_change: bool = False,
) -> User:
    if not actor.institution_id and not allow_primary_change:
        raise HTTPException(status_code=403, detail="Institution required")
    if new_role not in STAFF_ROLE_TARGETS:
        raise HTTPException(status_code=400, detail="Invalid role")

    institution_id = actor.institution_id
    if allow_primary_change and institution_id is None:
        target = db.query(User).filter(User.id == user_id, User.deleted_at.is_(None)).first()
        if not target:
            raise HTTPException(status_code=404, detail="User not found")
    else:
        target = _active_institution_user(db, user_id, institution_id)  # type: ignore[arg-type]

    if target.id == actor.id:
        raise HTTPException(status_code=400, detail="You cannot change your own role")

    if getattr(target, "is_primary_admin", False) and not allow_primary_change:
        raise HTTPException(
            status_code=403,
            detail="Only a super admin can change the primary administrator's role",
        )

    if new_role == UserRole.institution_admin and not allow_primary_change:
        # Extra permanent admins remain super-admin-provisioned.
        raise HTTPException(
            status_code=403,
            detail="Promoting a user to institution admin requires a super admin",
        )

    old_role = target.role
    if old_role == new_role:
        return target

    target.role = new_role
    if new_role != UserRole.institution_admin:
        target.is_primary_admin = False

    write_audit_log(
        db,
        action="user.role_change",
        target_type="user",
        target_id=target.email,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"from_role": old_role.value, "to_role": new_role.value},
    )
    db.commit()
    db.refresh(target)
    return target


def soft_delete_institution_user(
    db: Session,
    *,
    actor: User,
    user_id: UUID,
    allow_primary_removal: bool = False,
) -> User:
    if not actor.institution_id and not allow_primary_removal:
        raise HTTPException(status_code=403, detail="Institution required")

    if allow_primary_removal and actor.institution_id is None:
        target = db.query(User).filter(User.id == user_id, User.deleted_at.is_(None)).first()
        if not target:
            raise HTTPException(status_code=404, detail="User not found")
    else:
        target = _active_institution_user(db, user_id, actor.institution_id)  # type: ignore[arg-type]

    if target.id == actor.id:
        raise HTTPException(status_code=400, detail="You cannot remove your own account")

    if target.role == UserRole.super_admin:
        raise HTTPException(status_code=400, detail="Cannot soft-remove a super admin account")

    if getattr(target, "is_primary_admin", False) and not allow_primary_removal:
        raise HTTPException(
            status_code=403,
            detail="Only a super admin can soft-remove the primary administrator",
        )

    now = _now()
    target.deleted_at = now
    target.deleted_by = actor.id
    target.is_active = False
    if getattr(target, "is_primary_admin", False):
        target.is_primary_admin = False

    write_audit_log(
        db,
        action="user.soft_delete",
        target_type="user",
        target_id=target.email,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"user_id": str(target.id)},
    )
    db.commit()
    db.refresh(target)
    invalidate_admin_stats()  # active-user count changed
    return target
