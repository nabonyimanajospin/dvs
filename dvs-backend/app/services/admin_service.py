from datetime import datetime, timezone
from uuid import UUID
import logging

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.email_service import (
    send_institution_approved,
    send_institution_rejected,
    send_institution_suspended,
    send_institution_reactivated,
    send_new_user_welcome,
)
from app.services.signing import ensure_institution_signing_keys
from app.services.billing_service import ensure_institution_subscription
from app.services.stats_cache import invalidate_public_institutions

logger = logging.getLogger(__name__)


def _bump_institution_directory_caches() -> None:
    invalidate_public_institutions()


def list_pending_institutions(db: Session) -> list[Institution]:
    return db.query(Institution).filter(Institution.status == InstitutionStatus.pending).all()


def list_approved_institutions(db: Session) -> list[Institution]:
    return db.query(Institution).filter(Institution.status == InstitutionStatus.approved).all()


def list_suspended_institutions(db: Session) -> list[Institution]:
    return db.query(Institution).filter(Institution.status == InstitutionStatus.suspended).all()


def reject_institution(db: Session, institution_id: UUID, actor: User, reason: str = "") -> None:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status != InstitutionStatus.pending:
        raise HTTPException(status_code=400, detail="Only pending institutions can be rejected")

    name = row.name
    email = row.official_email
    write_audit_log(
        db,
        action="institution.reject",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"reason": reason.strip() or "No reason given"},
    )
    db.delete(row)
    db.commit()
    _bump_institution_directory_caches()
    try:
        send_institution_rejected(name, email, reason.strip())
    except Exception as exc:
        logger.error("Failed to send institution rejected email to %s: %s", email, exc)


def approve_institution(db: Session, institution_id: UUID, actor: User) -> Institution:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status != InstitutionStatus.pending:
        raise HTTPException(status_code=400, detail="Only pending institutions can be approved")

    row.status = InstitutionStatus.approved
    ensure_institution_signing_keys(db, row)
    ensure_institution_subscription(db, row.id)

    # Auto-create institution_admin user using the password provided during registration
    if row.pending_password_hash:
        existing_user = db.query(User).filter(User.email == row.official_email).first()
        chosen_at = datetime.now(timezone.utc).replace(tzinfo=None)
        if not existing_user:
            admin_user = User(
                institution_id=row.id,
                email=row.official_email,
                password_hash=row.pending_password_hash,
                role=UserRole.institution_admin,
                is_active=True,
                password_changed_at=chosen_at,
            )
            db.add(admin_user)
        else:
            existing_user.institution_id = row.id
            existing_user.role = UserRole.institution_admin
            existing_user.is_active = True
            existing_user.password_hash = row.pending_password_hash
            existing_user.password_changed_at = chosen_at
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
    _bump_institution_directory_caches()
    try:
        send_institution_approved(row.name, row.official_email)
    except Exception as exc:
        logger.error("Failed to send institution approved email to %s: %s", row.official_email, exc)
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
    _bump_institution_directory_caches()
    try:
        send_institution_suspended(row.name, row.official_email)
    except Exception as exc:
        logger.error("Failed to send institution suspended email to %s: %s", row.official_email, exc)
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
    _bump_institution_directory_caches()
    try:
        send_institution_reactivated(row.name, row.official_email)
    except Exception as exc:
        logger.error("Failed to send institution reactivated email to %s: %s", row.official_email, exc)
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
    _bump_institution_directory_caches()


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

    import threading
    def _send_welcome(**kwargs):
        try:
            send_new_user_welcome(**kwargs)
        except Exception as exc:
            logger.error("Failed to send welcome email to %s: %s", kwargs.get('to_email'), exc)
    threading.Thread(
        target=_send_welcome,
        kwargs={
            "to_email": normalized_email,
            "institution_name": inst.name,
            "role": role.value,
            "temp_password": password,
        },
        daemon=True,
    ).start()

    return user


def _ensure_admin_users_for_approved_institutions(db: Session) -> None:
    """
    Ensure all approved institutions have at least one user with the role of
    institution_admin. If none exists but pending_password_hash is present on the
    institution, create the admin user and clear the pending password hash.
    Also covers the case where pending_password_hash was cleared or is missing
    but status is approved.
    """
    import logging
    logger = logging.getLogger(__name__)
    try:
        institutions = (
            db.query(Institution)
            .filter(Institution.status == InstitutionStatus.approved)
            .all()
        )
        updated_count = 0

        for inst in institutions:
            admin_user = (
                db.query(User)
                .filter(
                    User.institution_id == inst.id,
                    User.role == UserRole.institution_admin,
                )
                .first()
            )
            if not admin_user:
                email = inst.official_email
                logger.info(
                    "Institution %s (%s) is approved but has no admin user. Healing...",
                    inst.name,
                    inst.code,
                )

                existing = db.query(User).filter(User.email == email).first()
                if existing:
                    existing.institution_id = inst.id
                    existing.role = UserRole.institution_admin
                    existing.is_active = True
                    if inst.pending_password_hash:
                        existing.password_hash = inst.pending_password_hash
                        inst.pending_password_hash = None
                    if existing.password_changed_at is None:
                        existing.password_changed_at = datetime.now(timezone.utc).replace(tzinfo=None)
                    logger.info("Promoted existing user %s to admin for institution %s", email, inst.name)
                    updated_count += 1
                else:
                    pass_hash = inst.pending_password_hash
                    if not pass_hash:
                        if settings.ENV.lower() == "production":
                            logger.error(
                                "Institution %s is approved but has no admin user or pending password hash. "
                                "Manual intervention required.",
                                inst.name,
                            )
                            continue
                        logger.warning(
                            "Institution %s is approved but has no admin user or pending password hash. Skipping auto-create.",
                            inst.name,
                        )
                        continue

                    new_admin = User(
                        institution_id=inst.id,
                        email=email,
                        password_hash=pass_hash,
                        role=UserRole.institution_admin,
                        is_active=True,
                        password_changed_at=datetime.now(timezone.utc).replace(tzinfo=None),
                    )
                    db.add(new_admin)
                    inst.pending_password_hash = None
                    logger.info("Created new admin user %s for institution %s", email, inst.name)
                    updated_count += 1

        if updated_count > 0:
            db.commit()
            logger.info("Database self-healing: resolved %d missing institution admin user accounts", updated_count)
    except Exception as exc:
        logger.error("Error during database admin user self-healing: %s", exc)


def heal_institution_admin_password_flags(db: Session) -> None:
    """Self-registered institution admins chose their password — do not force change."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    updated = (
        db.query(User)
        .filter(
            User.role == UserRole.institution_admin,
            User.password_changed_at.is_(None),
        )
        .update({User.password_changed_at: now}, synchronize_session=False)
    )
    if updated:
        db.commit()
        logging.getLogger(__name__).info("Healed password_changed_at for %d institution admin(s)", updated)

