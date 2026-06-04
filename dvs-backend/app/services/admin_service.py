from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.email_service import (
    send_institution_approved,
    send_institution_suspended,
    send_institution_reactivated,
)
from app.services.signing import ensure_institution_signing_keys


def list_pending_institutions(db: Session) -> list[Institution]:
    return db.query(Institution).filter(Institution.status == InstitutionStatus.pending).all()


def list_approved_institutions(db: Session) -> list[Institution]:
    return db.query(Institution).filter(Institution.status == InstitutionStatus.approved).all()


def list_suspended_institutions(db: Session) -> list[Institution]:
    return db.query(Institution).filter(Institution.status == InstitutionStatus.suspended).all()


def approve_institution(db: Session, institution_id: UUID, actor: User) -> Institution:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")

    row.status = InstitutionStatus.approved
    ensure_institution_signing_keys(db, row)

    # Auto-create institution_admin user using the password provided during registration
    if row.pending_password_hash:
        existing_user = db.query(User).filter(User.email == row.official_email).first()
        if not existing_user:
            admin_user = User(
                institution_id=row.id,
                email=row.official_email,
                password_hash=row.pending_password_hash,
                role=UserRole.institution_admin,
                is_active=True,
            )
            db.add(admin_user)
        row.pending_password_hash = None  # clear after use for security

    write_audit_log(
        db,
        action="institution.approve",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
    )
    db.commit()
    try:
        send_institution_approved(row.name, row.official_email)
    except Exception:
        pass  # email failure must not roll back a successful approval
    return row


def suspend_institution(db: Session, institution_id: UUID, actor: User) -> Institution:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status == InstitutionStatus.suspended:
        raise HTTPException(status_code=400, detail="Institution is already suspended")

    row.status = InstitutionStatus.suspended
    write_audit_log(
        db,
        action="institution.suspend",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
    )
    db.commit()
    try:
        send_institution_suspended(row.name, row.official_email)
    except Exception:
        pass
    return row


def reactivate_institution(db: Session, institution_id: UUID, actor: User) -> Institution:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status != InstitutionStatus.suspended:
        raise HTTPException(status_code=400, detail="Only suspended institutions can be reactivated")

    row.status = InstitutionStatus.approved
    write_audit_log(
        db,
        action="institution.reactivate",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
    )
    db.commit()
    try:
        send_institution_reactivated(row.name, row.official_email)
    except Exception:
        pass
    return row


def delete_institution(db: Session, institution_id: UUID, actor: User) -> None:
    from app.models.document import Document
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status != InstitutionStatus.suspended:
        raise HTTPException(status_code=400, detail="Only suspended institutions can be deleted")
    has_documents = db.query(Document).filter(Document.institution_id == institution_id).first()
    if has_documents:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete an institution that has registered documents. Revoke all documents first."
        )
    db.query(User).filter(User.institution_id == institution_id).delete()
    write_audit_log(
        db,
        action="institution.delete",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
    )
    db.delete(row)
    db.commit()


def create_institution_user(
    db: Session,
    institution_id: UUID,
    email: str,
    password: str,
    role: UserRole,
    actor: User,
) -> User:
    if role not in {UserRole.institution_admin, UserRole.registrar, UserRole.auditor}:
        raise HTTPException(status_code=400, detail="Invalid role for institution user")

    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")
    if inst.status != InstitutionStatus.approved:
        raise HTTPException(status_code=400, detail="Institution must be approved first")

    normalized_email = email.lower()
    existing = db.query(User).filter(User.email == normalized_email).first()
    if existing:
        raise HTTPException(status_code=409, detail="Email already in use")

    user = User(
        institution_id=institution_id,
        email=normalized_email,
        password_hash=hash_password(password),
        role=role,
        is_active=True,
    )
    db.add(user)
    write_audit_log(
        db,
        action="user.create",
        target_type="user",
        target_id=normalized_email,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"institution_id": str(institution_id), "role": role.value},
    )
    db.commit()
    return user
