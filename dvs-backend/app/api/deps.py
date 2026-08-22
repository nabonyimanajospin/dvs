
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.security import ALGORITHM
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User


def _extract_token_from_request(request: Request) -> str | None:
    auth = request.headers.get("Authorization")
    if auth and auth.lower().startswith("bearer "):
        return auth.split(" ", 1)[1]
    # fall back to cookie (httpOnly cookie set by /auth/login)
    return request.cookies.get("access_token")


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
    )
    token = _extract_token_from_request(request)
    if not token:
        raise credentials_exception
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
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
    except ValueError as exc:
        raise credentials_exception from exc

    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        raise credentials_exception

    # Invalidate tokens issued before the last password change/reset.
    changed_at = getattr(user, "password_changed_at", None)
    if changed_at is not None:
        from datetime import datetime, timezone

        iat = payload.get("iat")
        if iat is None:
            raise credentials_exception
        try:
            issued_at = datetime.fromtimestamp(int(iat), tz=timezone.utc)
        except (TypeError, ValueError, OSError) as exc:
            raise credentials_exception from exc
        changed_aware = changed_at if changed_at.tzinfo else changed_at.replace(tzinfo=timezone.utc)
        if issued_at < changed_aware:
            raise credentials_exception

    return user


def require_roles(*roles: UserRole):
    def role_checker(user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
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
    """Block staff actions when the institution is suspended or not approved."""
    if user.role == UserRole.super_admin:
        return user

    inst = getattr(user, "institution", None)
    if inst is None and user.institution_id:
        inst = _load_user_institution(db, user)

    if not inst:
        raise HTTPException(status_code=403, detail="Institution not found")
    if inst.status == InstitutionStatus.suspended:
        raise HTTPException(status_code=403, detail="Institution is suspended")
    if inst.status != InstitutionStatus.approved:
        raise HTTPException(status_code=403, detail="Institution is not active")
    return user


def require_active_roles(*roles: UserRole):
    def role_checker(user: User = Depends(require_active_institution_user)) -> User:
        if user.role not in roles:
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
    def role_checker(user: User = Depends(require_password_changed_institution_user)) -> User:
        if user.role not in roles:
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
    def role_checker(user: User = Depends(require_compliant_institution_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user

    return role_checker


def get_current_student_email(request: Request, db: Session = Depends(get_db)) -> str:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate student credentials",
    )
    token = None
    auth = request.headers.get("Authorization")
    if auth and auth.lower().startswith("bearer "):
        token = auth.split(" ", 1)[1]
    else:
        token = request.cookies.get("student_access_token")

    if not token:
        raise credentials_exception

    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
        subject = payload.get("sub")
        if not subject:
            raise credentials_exception
        if payload.get("type") != "access":
            raise credentials_exception

        if subject.startswith("holder:"):
            email = subject.split("holder:", 1)[1].strip().lower()
            if not email:
                raise credentials_exception
            return email

        if not subject.startswith("student:"):
            raise credentials_exception

        raw_id = subject.split("student:", 1)[1]
        try:
            student_id = UUID(raw_id)
        except ValueError:
            raise credentials_exception
        from app.models.student import Student
        student = db.query(Student).filter(Student.id == student_id).first()
        if not student or not student.email:
            raise credentials_exception
        return student.email.lower()

    except JWTError as exc:
        raise credentials_exception from exc
