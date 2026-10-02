"""Administrative credential recovery with one atomic audit and session update."""

from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.enums import UserRole
from app.models.refresh_session import RefreshSession
from app.models.support import PasswordResetToken
from app.models.user import User
from app.services.audit import write_audit_log


def reset_institution_user_password(db: Session, actor: User, user_id: UUID, new_password: str) -> User:
    if actor.role != UserRole.super_admin:
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    if not 8 <= len(new_password) <= 128 or not new_password.strip():
        raise HTTPException(status_code=400, detail="Password must contain 8 to 128 characters and cannot be blank")

    target = db.query(User).filter(User.id == user_id).with_for_update().first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.role == UserRole.super_admin or target.id == actor.id:
        raise HTTPException(status_code=400, detail="Use your account security settings to change a super admin password")

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    target.password_hash = hash_password(new_password)
    # Keep the JWT cutoff: null means an old access token could survive the reset.
    target.password_changed_at = now
    target.must_change_password = True
    db.query(RefreshSession).filter(
        RefreshSession.user_id == target.id,
        RefreshSession.revoked_at.is_(None),
    ).update({RefreshSession.revoked_at: now}, synchronize_session=False)
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == target.id,
        PasswordResetToken.used_at.is_(None),
    ).update({PasswordResetToken.used_at: now}, synchronize_session=False)
    write_audit_log(
        db,
        action="admin.user.password_reset",
        target_type="user",
        target_id=str(target.id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"target_email": target.email, "institution_id": str(target.institution_id)},
    )
    try:
        db.commit()
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        db.rollback()
        raise
    return target
