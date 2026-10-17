"""Break-glass recovery of a platform administrator account (used by scripts/reset_super_admin_password.py).

This is not reachable from the web: only someone with the server and its database can run it.
"""

from __future__ import annotations

import secrets
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.enums import UserRole
from app.models.refresh_session import RefreshSession
from app.models.user import User
from app.services.audit import write_audit_log

# Letters and digits only, with the look-alikes (0 O 1 l I) left out, so it can be typed from a screen without mistakes.
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"


def temporary_password(length: int = 20) -> str:
    return "".join(secrets.choice(_ALPHABET) for _ in range(length))


def list_super_admins(db: Session) -> list[User]:
    return db.query(User).filter(User.role == UserRole.super_admin).order_by(User.email).all()


def reset_super_admin_password(db: Session, email: str, *, reset_mfa: bool = False) -> str | None:
    """Give a platform administrator a new temporary password and sign them out everywhere.

    Returns the temporary password (shown once by the caller), or None when no platform administrator has that email.
    Only platform administrators are touched: an institution user can never be reset through this path.
    """
    user = next((admin for admin in list_super_admins(db) if admin.email.lower() == email.strip().lower()), None)
    if user is None:
        return None
    temporary = temporary_password()
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    user.password_hash = hash_password(temporary)
    user.password_changed_at = now
    user.must_change_password = True
    user.is_active = True
    if reset_mfa:
        user.mfa_enabled = False
        user.mfa_secret_encrypted = None
        user.mfa_recovery_codes = None
    for session in db.query(RefreshSession).filter(RefreshSession.user_id == user.id, RefreshSession.revoked_at.is_(None)).all():
        session.revoked_at = now
    write_audit_log(
        db, action="break_glass.super_admin_password_reset", target_type="user", target_id=str(user.id),
        actor_user_id=None, actor_role="server_operator", metadata={"email": user.email, "mfa_reset": bool(reset_mfa)},
    )
    db.commit()
    return temporary
