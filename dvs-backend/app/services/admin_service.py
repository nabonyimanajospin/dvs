import logging
from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.billing_service import ensure_institution_subscription
from app.services.email_service import (
    send_institution_approved,
    send_institution_reactivated,
    send_institution_rejected,
    send_institution_suspended,
    send_new_user_welcome,
)
from app.services.signing import ensure_institution_signing_keys
from app.services.stats_cache import (
    invalidate_admin_stats,
    invalidate_public_institutions,
)

logger = logging.getLogger(__name__)


def _bump_institution_directory_caches() -> None:
    invalidate_public_institutions()


def list_pending_institutions(db: Session) -> list[Institution]:
    return db.query(Institution).filter(Institution.status == InstitutionStatus.pending).all()


def list_approved_institutions(db: Session) -> list[Institution]:
    return db.query(Institution).filter(Institution.status == InstitutionStatus.approved).all()


def list_suspended_institutions(db: Session) -> list[Institution]:
    return db.query(Institution).filter(Institution.status == InstitutionStatus.suspended).all()


def list_archived_institutions(db: Session) -> list[Institution]:
    return db.query(Institution).filter(Institution.status == InstitutionStatus.archived).all()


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
    from app.models.document import Document
    from app.services.storage import storage
    
    docs = db.query(Document).filter(Document.institution_id == institution_id).all()
    for doc in docs:
        if doc.file_object_key:
            storage.delete(doc.file_object_key)
        if doc.stamped_pdf_key:
            storage.delete(doc.stamped_pdf_key)

    db.delete(row)
    db.commit()
    _bump_institution_directory_caches()
    try:
        send_institution_rejected(name, email, reason.strip())
    except Exception as exc:
        logger.error("Failed to send institution rejected email to %s: %s", email, exc)


def approve_institution(
    db: Session,
    institution_id: UUID,
    actor: User,
    reg_num_verified: bool = False,
    phone_independently_verified: bool = False,
    web_presence_verified: bool = False,
    email_domain_verified: bool = False,
    verification_notes: str | None = None,
) -> Institution:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status not in (InstitutionStatus.pending, InstitutionStatus.needs_info):
        raise HTTPException(status_code=400, detail="Only pending or needs_info institutions can be approved")

    # Soft gate check: If any checklist item is unchecked, mandatory note explaining rationale is required
    all_checked = reg_num_verified and phone_independently_verified and web_presence_verified and email_domain_verified
    if not all_checked and (not verification_notes or len(verification_notes.strip()) < 5):
        raise HTTPException(
            status_code=400,
            detail="A mandatory verification note is required when approving an institution with unchecked checklist items.",
        )

    row.status = InstitutionStatus.approved
    row.reg_num_verified = reg_num_verified
    row.phone_independently_verified = phone_independently_verified
    row.web_presence_verified = web_presence_verified
    row.email_domain_verified = email_domain_verified
    row.verification_notes = verification_notes.strip() if verification_notes else None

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
                is_primary_admin=True,
            )
            db.add(admin_user)
        else:
            existing_user.institution_id = row.id
            existing_user.role = UserRole.institution_admin
            existing_user.is_active = True
            existing_user.password_hash = row.pending_password_hash
            existing_user.password_changed_at = chosen_at
            existing_user.is_primary_admin = True
            existing_user.deleted_at = None
            existing_user.deleted_by = None
        row.pending_password_hash = None  # clear after use for security

    write_audit_log(
        db,
        action="institution.approve",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={
            "checklist": {
                "reg_num_verified": reg_num_verified,
                "phone_independently_verified": phone_independently_verified,
                "web_presence_verified": web_presence_verified,
                "email_domain_verified": email_domain_verified,
            },
            "notes": verification_notes.strip() if verification_notes else "",
        },
    )
    db.commit()
    _bump_institution_directory_caches()
    try:
        send_institution_approved(row.name, row.official_email)
    except Exception as exc:
        logger.error("Failed to send institution approved email to %s: %s", row.official_email, exc)
    return row


def request_more_info_institution(
    db: Session,
    institution_id: UUID,
    actor: User,
    message: str,
) -> Institution:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status not in (InstitutionStatus.pending, InstitutionStatus.needs_info):
        raise HTTPException(status_code=400, detail="Only pending institutions can be set to needs_info")
    if not message or not message.strip():
        raise HTTPException(status_code=400, detail="A message explaining what information is needed is required")

    row.status = InstitutionStatus.needs_info
    row.more_info_request_note = message.strip()

    write_audit_log(
        db,
        action="institution.request_info",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"message": message.strip()},
    )
    db.commit()
    _bump_institution_directory_caches()
    try:
        from app.services.email_service import send_institution_more_info_requested
        send_institution_more_info_requested(row.name, row.official_email, message.strip())
    except Exception as exc:
        logger.error("Failed to send institution more info requested email to %s: %s", row.official_email, exc)
    return row


def extend_trial_days(
    db: Session,
    institution_id: UUID,
    actor: User,
    extra_days: int,
    reason: str,
) -> Institution:
    """Extend institution free trial by N days with mandatory justification reason."""
    if extra_days <= 0 or extra_days > 365:
        raise HTTPException(status_code=400, detail="Extra trial days must be between 1 and 365")
    if not reason or not reason.strip():
        raise HTTPException(status_code=400, detail="A reason for the trial extension is required")

    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")

    from datetime import timedelta
    now = datetime.now(timezone.utc)
    current_end = row.trial_end_date
    if current_end is not None:
        if current_end.tzinfo is None:
            current_end = current_end.replace(tzinfo=timezone.utc)
        else:
            current_end = current_end.astimezone(timezone.utc)

    # If the trial still has remaining active days, add onto the existing end date.
    # If the trial already expired, start the extension from now.
    base_date = current_end if (current_end and current_end > now) else now
    new_end_dt = base_date + timedelta(days=extra_days)
    row.trial_end_date = new_end_dt.replace(tzinfo=None)
    if row.billing_status in ("trial_expired", "expired"):
        row.billing_status = "trial"

    write_audit_log(
        db,
        action="billing_trial_extended",
        target_type="Institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={
            "extra_days": extra_days,
            "reason": reason.strip(),
            "new_end_date": row.trial_end_date.isoformat(),
        },
    )
    db.commit()
    db.refresh(row)
    return row


def _invalidate_institution_verify_caches(db: Session, institution_id: UUID) -> None:
    """Drop cached verify results for every document of this institution.

    verify_document_and_log does not read the cache. Invalidation still runs so a
    planted VERIFIED entry cannot outlive a suspend, archive, or key revocation.
    """
    from app.models.document import Document
    from app.services.verify_cache import invalidate_verify_cache

    try:
        rows = (
            db.query(Document.public_document_id)
            .filter(Document.institution_id == institution_id)
            .all()
        )
    except Exception:
        return
    if not isinstance(rows, list):
        return
    for row in rows:
        public_id = row[0] if not isinstance(row, str) else row
        if isinstance(public_id, str) and public_id:
            invalidate_verify_cache(public_id)


def suspend_institution(db: Session, institution_id: UUID, actor: User) -> Institution:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status == InstitutionStatus.suspended:
        raise HTTPException(status_code=400, detail="Institution is already suspended")

    row.status = InstitutionStatus.suspended
    _invalidate_institution_verify_caches(db, institution_id)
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


def archive_institution(db: Session, institution_id: UUID, actor: User, reason: str = "") -> Institution:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status == InstitutionStatus.archived:
        raise HTTPException(status_code=400, detail="Institution is already archived")
    if row.status not in (InstitutionStatus.suspended, InstitutionStatus.approved):
        raise HTTPException(status_code=400, detail="Only approved or suspended institutions can be archived")
    cleaned_reason = (reason or "").strip()
    if not cleaned_reason:
        raise HTTPException(
            status_code=400,
            detail="An archive reason is required. Verifiers see it in plain words.",
        )

    row.status = InstitutionStatus.archived
    row.archive_reason = cleaned_reason
    _invalidate_institution_verify_caches(db, institution_id)
    write_audit_log(
        db,
        action="institution.archive",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"reason": cleaned_reason},
    )
    db.commit()
    _bump_institution_directory_caches()
    return row


def restore_institution(db: Session, institution_id: UUID, actor: User, reason: str = "") -> Institution:
    """Move an archived institution back to suspended (never straight to approved).

    Suspended is the safe landing state: the institution stays locked out until a
    super admin deliberately reactivates it, and the existing suspended-only
    reactivate/delete flows then apply unchanged.
    """
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status != InstitutionStatus.archived:
        raise HTTPException(status_code=400, detail="Only archived institutions can be restored")

    row.status = InstitutionStatus.suspended
    write_audit_log(
        db,
        action="institution.restore",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={
            "from_status": "archived",
            "to_status": "suspended",
            "reason": reason.strip() or "Restored from archive by super admin",
        },
    )
    db.commit()
    _bump_institution_directory_caches()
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
        must_change_password=role in {UserRole.registrar, UserRole.auditor},
        password_changed_at=None,
        is_primary_admin=False,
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
    invalidate_admin_stats()  # active-user count changed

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
                    User.deleted_at.is_(None),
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
                    existing.deleted_at = None
                    existing.deleted_by = None
                    existing.is_primary_admin = True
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
                        is_primary_admin=True,
                    )
                    db.add(new_admin)
                    inst.pending_password_hash = None
                    logger.info("Created new admin user %s for institution %s", email, inst.name)
                    updated_count += 1

        if updated_count > 0:
            db.commit()
            invalidate_admin_stats()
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


def rotate_institution_key(db: Session, institution_id: UUID, actor: User, reason: str = "") -> dict:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if row.status not in (InstitutionStatus.approved, InstitutionStatus.suspended):
        raise HTTPException(status_code=400, detail="Only approved or suspended institutions can rotate signing keys")

    from app.services.signing import rotate_institution_signing_key
    new_pub_key = rotate_institution_signing_key(db, row)
    write_audit_log(
        db,
        action="institution.rotate_key",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"reason": reason.strip() or "Scheduled/manual key rotation"},
    )
    db.commit()
    db.refresh(row)
    return {
        "institution_id": str(institution_id),
        "status": "rotated",
        "signing_key_state": row.signing_key_state,
        "signing_public_key_pem": new_pub_key,
        "signing_key_created_at": row.signing_key_created_at.isoformat() if row.signing_key_created_at else None,
    }


def revoke_institution_key(db: Session, institution_id: UUID, actor: User, reason: str = "") -> dict:
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Institution not found")
    if not reason or not reason.strip():
        raise HTTPException(status_code=400, detail="Revocation reason is required for security tracking")

    from app.services.signing import revoke_institution_signing_key
    revoke_institution_signing_key(db, row, reason=reason)
    _invalidate_institution_verify_caches(db, institution_id)
    write_audit_log(
        db,
        action="institution.revoke_key",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"reason": reason.strip()},
    )
    db.commit()
    db.refresh(row)
    return {
        "institution_id": str(institution_id),
        "status": "revoked",
        "signing_key_state": row.signing_key_state,
        "signing_key_retired_at": row.signing_key_retired_at.isoformat() if row.signing_key_retired_at else None,
    }


