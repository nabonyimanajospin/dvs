from sqlalchemy.orm import Session, joinedload

from app.models.billing import InstitutionSubscription
from app.models.enums import UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.mfa_policy import mfa_enrollment_required
from app.services.user_access import get_active_delegation, get_effective_role


def user_must_change_password(user: User) -> bool:
    return bool(getattr(user, "must_change_password", False)) or (
        getattr(user, "password_changed_at", None) is None
        and user.role not in {UserRole.super_admin, UserRole.institution_admin}
    )


def build_current_user_payload(db: Session, user: User) -> dict:
    terms_agreed = True
    if user.institution_id:
        inst = db.query(Institution).filter(Institution.id == user.institution_id).first()
        terms_agreed = bool(inst and getattr(inst, "terms_agreed_at", None))
    # Only staff with a system-assigned temporary password must change on first login.
    # Institution admins who chose their password at registration are not forced.
    must_change_password = user_must_change_password(user)
    effective = get_effective_role(db, user)
    delegation = get_active_delegation(db, user)
    plan_slug = None
    plan_name = None
    if user.institution_id:
        from app.services.billing_service import align_subscription_to_confirmed_payment

        align_subscription_to_confirmed_payment(db, user.institution_id)
        sub = (
            db.query(InstitutionSubscription)
            .options(joinedload(InstitutionSubscription.plan))
            .filter(InstitutionSubscription.institution_id == user.institution_id)
            .first()
        )
        if sub and sub.plan:
            plan_slug = sub.plan.slug
            plan_name = sub.plan.name
    return {
        "id": str(user.id),
        "email": user.email,
        "role": user.role.value,
        "effective_role": effective.value,
        "is_primary_admin": bool(getattr(user, "is_primary_admin", False)),
        "delegation": (
            {
                "id": str(delegation.id),
                "expires_at": delegation.expires_at.isoformat(),
                "grantor_user_id": str(delegation.grantor_user_id),
            }
            if delegation
            else None
        ),
        "institution_id": str(user.institution_id) if user.institution_id else None,
        "plan_slug": plan_slug,
        "plan_name": plan_name,
        "terms_agreed": terms_agreed,
        "must_change_password": must_change_password,
        "mfa_enabled": bool(getattr(user, "mfa_enabled", False)),
        "must_enroll_mfa": mfa_enrollment_required(user),
    }
