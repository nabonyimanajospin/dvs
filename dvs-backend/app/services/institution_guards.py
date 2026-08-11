from fastapi import HTTPException

from app.models.enums import InstitutionStatus, UserRole
from app.models.user import User


def require_operational_institution(actor: User) -> None:
    """Block mutations when the user's institution is missing, suspended, or not approved."""
    if actor.role == UserRole.super_admin:
        return
    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="User must belong to an institution")
    institution = getattr(actor, "institution", None)
    if not institution or institution.status != InstitutionStatus.approved:
        raise HTTPException(status_code=403, detail="Institution is not active")


def require_institution_feature(actor: User, *, has_students: bool = False, has_courses: bool = False, has_grades: bool = False) -> None:
    institution = getattr(actor, "institution", None)
    if not institution:
        raise HTTPException(status_code=403, detail="User must belong to an institution")
    if has_students and not institution.has_students:
        raise HTTPException(status_code=403, detail="Student management is disabled for this institution")
    if has_courses and not institution.has_courses:
        raise HTTPException(status_code=403, detail="Course records are disabled for this institution")
    if has_grades and not institution.has_grades:
        raise HTTPException(status_code=403, detail="Grade records are disabled for this institution")
