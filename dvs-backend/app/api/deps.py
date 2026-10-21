
from datetime import datetime, timezone
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from jose import JWTError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import decode_session_token
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.mfa_policy import MFA_REQUIRED_MESSAGE, mfa_enrollment_required


def extract_bearer_or_cookie(request: Request, cookie_name: str) -> str | None:
    auth = request.headers.get("Authorization")
    if auth and auth.lower().startswith("bearer "):
        return auth.split(" ", 1)[1]
    return request.cookies.get(cookie_name)


def token_issued_before_password_change(payload: dict, user: User) -> bool:
    """True when this JWT is older than the last password change (must reject)."""
    changed_at = getattr(user, "password_changed_at", None)
    if changed_at is None:
        return False
    iat = payload.get("iat")
    if iat is None:
        return True
    try:
        issued_at = datetime.fromtimestamp(float(iat), tz=timezone.utc)
    except (TypeError, ValueError, OSError, OverflowError):
        return True
    changed_aware = changed_at if changed_at.tzinfo else changed_at.replace(tzinfo=timezone.utc)
    return issued_at < changed_aware


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
    )
    token = extract_bearer_or_cookie(request, "access_token")
    if not token:
        raise credentials_exception
    try:
        payload = decode_session_token(token, "access")
        subject = payload.get("sub")
        if subject is None:
            raise credentials_exception
        # Refresh tokens must not be accepted as session credentials.
        if payload.get("type") != "access":
            raise credentials_exception
    except JWTError as exc:
        raise credentials_exception from exc

    try:
        user_id = UUID(subject)
    except (ValueError, TypeError, AttributeError) as exc:
        raise credentials_exception from exc

    user = db.query(User).filter(User.id == user_id, User.deleted_at.is_(None)).first()
    if not user or not user.is_active:
        raise credentials_exception

    if token_issued_before_password_change(payload, user):
        raise credentials_exception

    # R06: Check if the access token JTI has been revoked (e.g. after logout).
    # This prevents replay of a copied access token that was valid at logout time.
    jti = payload.get("jti")
    if jti:
        from app.models.refresh_session import RevokedToken
        if db.query(RevokedToken).filter(RevokedToken.jti == jti).first():
            raise credentials_exception

    from app.services.user_access import bind_delegation_context

    bind_delegation_context(db, user)
    return user


def require_roles(*roles: UserRole):
    def role_checker(
        user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        from app.services.user_access import get_effective_role

        if get_effective_role(db, user) not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        if mfa_enrollment_required(user):
            raise HTTPException(status_code=403, detail=MFA_REQUIRED_MESSAGE)
        return user

    return role_checker


def _load_user_institution(db: Session, user: User) -> Institution | None:
    if not user.institution_id:
        return None
    return db.query(Institution).filter(Institution.id == user.institution_id).first()


def require_active_institution_user(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    """Block staff actions when user or institution is inactive/suspended/not approved."""
    if not getattr(user, "is_active", True):
        raise HTTPException(status_code=403, detail="User account is inactive")

    if user.role == UserRole.super_admin:
        if mfa_enrollment_required(user):
            raise HTTPException(status_code=403, detail=MFA_REQUIRED_MESSAGE)
        return user

    if getattr(user, "must_change_password", False):
        raise HTTPException(status_code=403, detail="Password change required before accessing this resource")

    inst = getattr(user, "institution", None)
    if inst is None and user.institution_id:
        inst = _load_user_institution(db, user)

    if not inst:
        raise HTTPException(status_code=403, detail="Institution not found")
    if inst.status == InstitutionStatus.suspended:
        raise HTTPException(status_code=403, detail="Institution is suspended")
    if inst.status == InstitutionStatus.archived:
        raise HTTPException(status_code=403, detail="Institution is archived")
    if inst.status != InstitutionStatus.approved:
        raise HTTPException(status_code=403, detail="Institution is not active")
    return user


def require_active_roles(*roles: UserRole):
    def role_checker(
        user: User = Depends(require_active_institution_user),
        db: Session = Depends(get_db),
    ) -> User:
        from app.services.user_access import get_effective_role

        if get_effective_role(db, user) not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user

    return role_checker


def require_password_changed_institution_user(
    user: User = Depends(require_active_institution_user),
) -> User:
    """Staff with admin-assigned temp passwords must change; self-registered admins need not."""
    if user.role in (UserRole.super_admin, UserRole.institution_admin):
        return user

    if getattr(user, "password_changed_at", None) is None:
        raise HTTPException(status_code=403, detail="Password change required before accessing this resource")

    return user


def require_password_changed_roles(*roles: UserRole):
    def role_checker(
        user: User = Depends(require_password_changed_institution_user),
        db: Session = Depends(get_db),
    ) -> User:
        from app.services.user_access import get_effective_role

        if get_effective_role(db, user) not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user

    return role_checker


def require_compliant_institution_user(
    user: User = Depends(require_active_institution_user),
    db: Session = Depends(get_db),
) -> User:
    """Enforce password change and terms acceptance for sensitive institution routes."""
    if user.role == UserRole.super_admin:
        return user

    if user.role == UserRole.institution_admin:
        inst = getattr(user, "institution", None)
        if inst is None and user.institution_id:
            inst = _load_user_institution(db, user)
        if inst and not getattr(inst, "terms_agreed_at", None):
            raise HTTPException(status_code=403, detail="Terms acceptance required")

    elif getattr(user, "password_changed_at", None) is None:
        raise HTTPException(status_code=403, detail="Password change required before accessing this resource")

    return user


def require_compliant_roles(*roles: UserRole):
    def role_checker(
        user: User = Depends(require_compliant_institution_user),
        db: Session = Depends(get_db),
    ) -> User:
        from app.services.user_access import get_effective_role

        if get_effective_role(db, user) not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user

    return role_checker


def get_current_student_email(request: Request, db: Session = Depends(get_db)) -> str:
    """Resolve the caller's email from a student portal JWT.

    SECURITY (A11): Identity is read directly from the verified JWT 'sub' claim
    and never re-derived from the database. This means:

    - Session identity is frozen at login time. If staff rename a student
      profile after the holder has logged in, the old email remains authoritative
      for this session — preventing silent identity reassignment.
    - No extra DB round-trip on every authenticated student API call.
    - Both token formats use the same shape: "{prefix}:{email}", so the
      parsing path is uniform for "student:" and "holder:" tokens.

    Token formats accepted:
        student:{email}  — issued to holders who have a linked Student profile
        holder:{email}   — issued to holders who only appear in Document.holder_email
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate student credentials",
    )
    token = extract_bearer_or_cookie(request, "student_access_token")
    if not token:
        raise credentials_exception

    try:
        payload = decode_session_token(token, "access")
    except JWTError as exc:
        raise credentials_exception from exc

    subject: str | None = payload.get("sub")
    if not subject:
        raise credentials_exception

    # Reject non-access tokens (e.g. a refresh token presented as an access token)
    if payload.get("type") != "access":
        raise credentials_exception

    jti = payload.get("jti")
    if jti:
        from app.models.refresh_session import RevokedToken
        if db.query(RevokedToken).filter(RevokedToken.jti == jti).first():
            raise credentials_exception

    for prefix in ("student:", "holder:"):
        if subject.startswith(prefix):
            email = subject[len(prefix):].strip().lower()
            if email:
                return email
            break

    raise credentials_exception
