import os

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.enums import InstitutionStatus
from app.models.institution import Institution
from app.models.user import User
from app.schemas.institution import InstitutionCreate, InstitutionSettingsUpdate
from app.services.audit import write_audit_log
from app.services.email_service import build_institution_registration_received
from app.services.outbox_service import queue_email_after_commit
from app.services.stats_cache import invalidate_admin_stats
from app.services.text_sanitizer import sanitize_text
from app.services.upload_validation import validate_logo_content


def validate_institution_request(db: Session, payload: InstitutionCreate) -> None:
    name = sanitize_text(payload.name)
    code = sanitize_text(payload.code).upper()
    official_email = payload.official_email.lower()

    existing_name = db.query(Institution).filter(
        func.lower(Institution.name) == name.lower()
    ).first()
    if existing_name:
        if existing_name.status == InstitutionStatus.suspended:
            raise HTTPException(status_code=409, detail="This institution has been suspended. Please contact DDVS support to reactivate your account.")
        raise HTTPException(status_code=409, detail="An institution with this name already exists")

    existing_code = db.query(Institution).filter(
        Institution.code == code
    ).first()
    if existing_code:
        if existing_code.status == InstitutionStatus.suspended:
            raise HTTPException(status_code=409, detail="This institution has been suspended. Please contact DDVS support to reactivate your account.")
        raise HTTPException(status_code=409, detail="This institution code is already taken")

    existing_email = db.query(Institution).filter(
        Institution.official_email == official_email
    ).first()
    if existing_email:
        if existing_email.status == InstitutionStatus.suspended:
            raise HTTPException(status_code=409, detail="This institution has been suspended. Please contact DDVS support to reactivate your account.")
        raise HTTPException(status_code=409, detail="This email address is already registered")

    if db.query(User).filter(
        User.email == official_email
    ).first():
        raise HTTPException(status_code=409, detail="This email address is already in use")


def create_institution_request(db: Session, payload: InstitutionCreate) -> Institution:
    validate_institution_request(db, payload)
    row = Institution(
        name=sanitize_text(payload.name),
        code=sanitize_text(payload.code).upper(),
        official_email=payload.official_email.lower(),
        pending_password_hash=hash_password(payload.password),
        institution_type=payload.institution_type,
        accreditation_body=sanitize_text(payload.accreditation_body),
        website=payload.website,
        registration_number=sanitize_text(payload.registration_number) if payload.registration_number else None,
        phone_number=sanitize_text(payload.phone_number) if payload.phone_number else None,
        physical_address=sanitize_text(payload.physical_address) if payload.physical_address else None,
        applicant_name=sanitize_text(payload.applicant_name) if payload.applicant_name else None,
        applicant_role=sanitize_text(payload.applicant_role) if payload.applicant_role else None,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    invalidate_admin_stats()  # pending-institution count changed

    queue_email_after_commit(
        db, row.official_email, *build_institution_registration_received(row.name), kind="institution_registration_received",
    )

    return row


ACCREDITATION_MAX_BYTES = 5 * 1024 * 1024


def attach_accreditation_file(db: Session, institution: Institution, filename: str, content: bytes) -> Institution:
    """Keep the applicant's accreditation document with a pending application.

    Only a pending application with no file yet accepts one, and only a real PDF, PNG or JPEG
    is kept (checked by its content, not by its name or declared type).
    """
    import hashlib
    from uuid import uuid4

    from app.services.storage import storage
    from app.services.upload_validation import validate_pdf_content

    if institution.status != InstitutionStatus.pending:
        raise HTTPException(status_code=409, detail="This application is no longer open for new documents.")
    if institution.accreditation_file_key:
        raise HTTPException(status_code=409, detail="A document is already attached to this application.")
    if not content or len(content) > ACCREDITATION_MAX_BYTES:
        raise HTTPException(status_code=400, detail="The document must be between 1 byte and 5 MB.")
    if content.startswith(b"%PDF"):
        validate_pdf_content(content)
        extension = ".pdf"
    elif content.startswith(b"\x89PNG\r\n\x1a\n"):
        extension = ".png"
    elif content.startswith(b"\xff\xd8\xff"):
        extension = ".jpg"
    else:
        raise HTTPException(status_code=400, detail="The document must be a PDF, PNG or JPEG file.")

    key = f"accreditation/{institution.id}/{uuid4().hex}{extension}"
    storage().save(key, content)
    institution.accreditation_file_key = key
    institution.accreditation_file_name = sanitize_text(os.path.basename(filename or "document"))[:200] or "document"
    institution.accreditation_file_sha256 = hashlib.sha256(content).hexdigest()
    write_audit_log(
        db, action="institution.accreditation_file_attached", target_type="institution", target_id=str(institution.id),
        actor_user_id=None, actor_role="applicant", metadata={"sha256": institution.accreditation_file_sha256, "bytes": len(content)},
    )
    db.commit()
    return institution


def update_institution_settings(db: Session, actor: User, payload: InstitutionSettingsUpdate) -> Institution:
    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    changed: dict = {}

    if payload.has_students is not None:
        # Boolean cascade: no students implies no courses or grades
        has_students = payload.has_students
        inst.has_students = has_students
        if not has_students:
            inst.has_courses = False
            inst.has_grades = False
            changed["has_courses"] = False
            changed["has_grades"] = False
        changed["has_students"] = has_students

    if payload.has_courses is not None:
        has_courses = payload.has_courses
        # Cannot enable courses if students disabled
        if has_courses and not inst.has_students:
            raise HTTPException(status_code=400, detail="Cannot enable courses when has_students is false")
        inst.has_courses = has_courses
        if not has_courses:
            inst.has_grades = False
            changed["has_grades"] = False
        changed["has_courses"] = has_courses

    if payload.has_grades is not None:
        has_grades = payload.has_grades
        if has_grades and not inst.has_courses:
            raise HTTPException(status_code=400, detail="Cannot enable grades when has_courses is false")
        inst.has_grades = has_grades
        changed["has_grades"] = has_grades

    if payload.holder_label is not None:
        inst.holder_label = sanitize_text(payload.holder_label)
        changed["holder_label"] = inst.holder_label

    if payload.default_evidence_type is not None:
        inst.default_evidence_type = payload.default_evidence_type
        changed["default_evidence_type"] = inst.default_evidence_type

    if payload.default_qr_position is not None:
        inst.default_qr_position = payload.default_qr_position
        changed["default_qr_position"] = inst.default_qr_position

    if payload.logo_url is not None:
        new_logo = payload.logo_url.strip() or None
        # A DDVS-stored logo may only be this institution's own upload, never another institution's file.
        if new_logo and new_logo.startswith("/assets/logos/") and not new_logo.startswith(f"/assets/logos/{inst.id}."):
            raise HTTPException(
                status_code=422,
                detail="Upload your logo with the Upload logo button, or paste a link that starts with https://",
            )
        inst.logo_url = new_logo
        changed["logo_url"] = inst.logo_url

    if payload.website is not None:
        inst.website = payload.website.strip() or None
        changed["website"] = inst.website

    if payload.allow_public_pdf is not None:
        inst.allow_public_pdf = payload.allow_public_pdf
        changed["allow_public_pdf"] = inst.allow_public_pdf

    if changed:
        write_audit_log(
            db,
            action="institution.settings_updated",
            target_type="institution",
            target_id=str(inst.id),
            actor_user_id=actor.id,
            actor_role=actor.role.value,
            metadata=changed,
        )
        db.commit()
        db.refresh(inst)

    return inst


def upload_institution_logo(db: Session, actor: User, content: bytes) -> Institution:
    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    ext = validate_logo_content(content)
    from pathlib import Path

    from app.core.config import settings

    logo_dir = Path(settings.LOGO_DIR)
    logo_dir.mkdir(parents=True, exist_ok=True)
    logo_filename = f"{inst.id}{ext}"
    (logo_dir / logo_filename).write_bytes(content)
    inst.logo_url = f"/assets/logos/{logo_filename}"

    write_audit_log(
        db,
        action="institution.logo_uploaded",
        target_type="institution",
        target_id=str(inst.id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"logo_url": inst.logo_url},
    )
    db.commit()
    db.refresh(inst)
    return inst
