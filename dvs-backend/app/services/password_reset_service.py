from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models.enums import UserRole
from app.models.support import PasswordResetToken
from app.models.user import User
from app.services.audit import write_audit_log


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _frontend_base() -> str:
    base = settings.VERIFY_BASE_URL.rsplit("/verify", 1)[0]
    return base.rstrip("/")


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def request_password_reset(db: Session, email: str) -> None:
    """Always succeeds from caller's perspective (no email enumeration)."""
    normalized = email.strip().lower()
    user = db.query(User).filter(User.email == normalized).first()
    if not user or not user.is_active:
        return
    # Intentional: super_admin must not use email-link reset (highest privilege).
    # Recovery is off-system / manual. Silent return preserves email non-enumeration
    # (same generic API response as unknown emails). UI on /dvs-admin explains this.
    if user.role == UserRole.super_admin:
        return

    raw_token = secrets.token_urlsafe(32)
    token_hash = _hash_token(raw_token)
    expires = _now() + timedelta(hours=2)

    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.used_at.is_(None),
    ).update({PasswordResetToken.used_at: _now()}, synchronize_session=False)

    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=expires,
        )
    )

    reset_url = f"{_frontend_base()}/reset-password?token={raw_token}"
    from app.services.outbox_service import queue_transactional_email
    body_html = (
        f"<p>Hello,</p>"
        f"<p>A password reset was requested for your DDVS account. Click the link below to set a new password:</p>"
        f"<p><a href='{reset_url}'>Reset your password</a></p>"
        f"<p>This link expires in 2 hours. If you did not request this, you can safely ignore this email.</p>"
    )
    queue_transactional_email(
        db,
        recipient=user.email,
        subject="DDVS: Password Reset Request",
        body=body_html,
        metadata={"type": "password_reset", "user_id": str(user.id)},
    )

    write_audit_log(
        db,
        action="auth.password_reset_requested",
        target_type="user",
        target_id=user.email,
        actor_user_id=None,
        actor_role="anonymous",
    )
    db.commit()


def reset_password_with_token(db: Session, token: str, new_password: str) -> None:
    if len(new_password) < 10:
        raise HTTPException(status_code=400, detail="Password must be at least 10 characters")

    token_hash = _hash_token(token.strip())
    row = (
        db.query(PasswordResetToken)
        .filter(
            PasswordResetToken.token_hash == token_hash,
            PasswordResetToken.used_at.is_(None),
        )
        .with_for_update()
        .first()
    )
    if not row or row.expires_at < _now():
        raise HTTPException(status_code=400, detail="Invalid or expired reset link")

    user = db.query(User).filter(User.id == row.user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=400, detail="Invalid or expired reset link")

    user.password_hash = hash_password(new_password)
    user.password_changed_at = _now()
    user.must_change_password = False
    row.used_at = _now()

    from app.services.refresh_session_service import revoke_user_sessions
    # Keep the password change, token consumption, refresh revocation, and audit
    # record in one transaction. The caller's commit below is the transaction boundary.
    revoke_user_sessions(db, user.id, commit=False)

    write_audit_log(
        db,
        action="auth.password_reset_completed",
        target_type="user",
        target_id=user.email,
        actor_user_id=user.id,
        actor_role=user.role.value,
    )
    db.commit()
