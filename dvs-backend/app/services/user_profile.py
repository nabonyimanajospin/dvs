from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models.enums import UserRole
from app.models.institution import Institution
from app.models.user import User


def build_current_user_payload(db: Session, user: User) -> dict:
    terms_agreed = True
    if user.institution_id:
        inst = db.query(Institution).filter(Institution.id == user.institution_id).first()
        terms_agreed = bool(inst and getattr(inst, "terms_agreed_at", None))
    # Only staff with a system-assigned temporary password must change on first login.
    # Institution admins who chose their password at registration are not forced.
    must_change_password = (
        user.password_changed_at is None
        and user.role != UserRole.super_admin
        and user.role != UserRole.institution_admin
    )
    return {
        "id": str(user.id),
        "email": user.email,
        "role": user.role.value,
        "institution_id": str(user.institution_id) if user.institution_id else None,
        "terms_agreed": terms_agreed,
        "must_change_password": must_change_password,
        "mfa_enabled": bool(getattr(user, "mfa_enabled", False)),
    }
