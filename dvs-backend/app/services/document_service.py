import logging
import re
from pathlib import Path
from datetime import datetime, timezone
from urllib.parse import quote

from fastapi import HTTPException, UploadFile
from sqlalchemy import func
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

from app.core.config import settings
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.document_id import generate_public_document_id
from app.services.email_service import (
    send_document_disputed_institution_notice,
    send_document_revoked_holder_notice,
    send_document_registered_student_notice,
)
from app.services.evidence_metadata import metadata_canonical_hash, validate_metadata
from app.services.file_integrity import sha256_bytes
from app.services.pdf_embed import embed_qr_in_pdf
from app.services.qr import generate_qr_image, generate_qr_bytes
from app.services.signing import sign_document_for_institution
from app.services.storage import storage
from app.services.text_sanitizer import normalize_for_matching, sanitize_text

CUSTOM_DOCUMENT_ID_PATTERN = re.compile(r"^[A-Za-z0-9\-_/]+$")


def list_documents_for_actor(db: Session, actor: User) -> list[Document]:
    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="User must belong to an institution")

    return (
        db.query(Document)
        .filter(Document.institution_id == actor.institution_id)
        .order_by(Document.created_at.desc())
        .all()
    )


def _safe_storage_id(document_id: str) -> str:
    return re.sub(r"[^A-Za-z0-9\-_]", "_", document_id)


def _resolve_public_document_id(db: Session, actor: User, document_type: str, issue_year: int, custom_document_id: str | None) -> str:
    if not custom_document_id or not custom_document_id.strip():
        return generate_public_document_id(actor.institution.code, document_type, issue_year)

    public_id = custom_document_id.strip()
    if len(public_id) < 3 or len(public_id) > 80:
        raise HTTPException(status_code=422, detail="Custom Document ID must be between 3 and 80 characters")
    if not CUSTOM_DOCUMENT_ID_PATTERN.match(public_id):
        raise HTTPException(
            status_code=422,
            detail="Custom Document ID may contain only letters, numbers, hyphens, underscores, or slashes",
        )
    if db.query(Document).filter(Document.public_document_id == public_id).first():
        raise HTTPException(
            status_code=409,
            detail="This Document ID is already registered on DVS. Please use a different one.",
        )
    return public_id


def create_document_record(
    db: Session,
    actor: User,
    holder_name: str,
    document_type: str,
    department: str,
    issue_year: int,
    grade_class: str | None,
    source_file: UploadFile | None,
    commit: bool = True,
    custom_document_id: str | None = None,
    custom_id_agreed_at: datetime | None = None,
    expires_at: datetime | None = None,
    student_id=None,
    evidence_type: str = "full_transcript",
    document_metadata: dict | None = None,
    holder_email: str | None = None,
) -> Document:
    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="User must belong to an institution")

    if not actor.institution or actor.institution.status != InstitutionStatus.approved:
        raise HTTPException(status_code=403, detail="Institution is not approved")

    # Validate issue_year
    current_year = datetime.now(timezone.utc).year
    if issue_year > current_year:
        raise HTTPException(
            status_code=400,
            detail=f"Issue year cannot be in the future. Current year is {current_year}"
        )
    if issue_year < 1900:
        raise HTTPException(
            status_code=400,
            detail="Issue year cannot be before 1900"
        )

    holder_name = sanitize_text(holder_name)
    document_type = sanitize_text(document_type).upper()
    department = sanitize_text(department)
    grade_class = sanitize_text(grade_class) if grade_class else None
    normalized_holder_name = normalize_for_matching(holder_name)
    normalized_department = normalize_for_matching(department)

    # Check duplicate data — same holder, type, department, year at this institution.
    # Matching uses the same normalization as the sanitizer so minor formatting differences
    # do not create duplicate records unexpectedly.
    existing = db.query(Document).filter(
        Document.institution_id == actor.institution_id,
        Document.holder_name.ilike(holder_name),
        Document.document_type == document_type,
        Document.department.ilike(department),
        Document.issue_year == issue_year,
    ).first()
    if not existing and (normalized_holder_name or normalized_department):
        existing = db.query(Document).filter(
            Document.institution_id == actor.institution_id,
            func.lower(func.trim(Document.holder_name)) == normalized_holder_name,
            Document.document_type == document_type,
            func.lower(func.trim(Document.department)) == normalized_department,
            Document.issue_year == issue_year,
        ).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"A document for '{holder_name}' with the same type, department and year already exists. Document ID: {existing.public_document_id}"
        )

    uses_custom_id = bool(custom_document_id and custom_document_id.strip())

    # Validate and clean metadata
    clean_metadata = validate_metadata(evidence_type, document_metadata or {})
    meta_hash = metadata_canonical_hash(clean_metadata)

    # Validate student belongs to same institution
    if student_id:
        from app.models.student import Student
        student = db.query(Student).filter(
            Student.id == student_id,
            Student.institution_id == actor.institution_id,
        ).first()
        if not student:
            raise HTTPException(status_code=404, detail="Student not found in your institution")

    public_id = _resolve_public_document_id(db, actor, document_type, issue_year, custom_document_id)
    safe_file_id = _safe_storage_id(public_id)

    # Maker-Checker Flow: default status to pending_approval for registrars, active for admins
    status = DocumentStatus.active
    if actor.role == UserRole.registrar:
        status = DocumentStatus.pending_approval

    file_hash = None
    object_key = None
    stamped_pdf_key = None
    storage_backend = storage()

    if source_file:
        content = source_file.file.read()
        file_hash = sha256_bytes(content)

        # Check duplicate PDF — same file already registered by this institution
        existing_pdf = db.query(Document).filter(
            Document.institution_id == actor.institution_id,
            Document.file_sha256 == file_hash,
        ).first()
        if existing_pdf:
            raise HTTPException(
                status_code=409,
                detail=f"This exact PDF file has already been registered. Document ID: {existing_pdf.public_document_id}"
            )

        source_filename = Path(source_file.filename or "document.pdf").name
        object_key = f"{safe_file_id}_original_{source_filename}"
        storage_backend.save(object_key, content)

    # Signature logic if active immediately (institution_admin)
    # PIN generation removed — OTP via email is used instead
    signature = None
    qr_path = "pending"

    if status == DocumentStatus.active:
        # Generate QR code dynamically in-memory and stamp PDF
        verify_url = f"{settings.VERIFY_BASE_URL}/{quote(public_id, safe='')}"
        qr_bytes = generate_qr_bytes(verify_url)
        qr_path = f"{safe_file_id}_qr.png"

        if source_file:
            try:
                stamped_bytes = embed_qr_in_pdf(content, qr_bytes, public_id)
                stamped_pdf_key = f"{safe_file_id}_stamped.pdf"
                storage_backend.save(f"stamped/{stamped_pdf_key}", stamped_bytes)
            except Exception:
                stamped_pdf_key = None

        signature = sign_document_for_institution(
            db=db,
            institution=actor.institution,
            public_document_id=public_id,
            holder_name=holder_name,
            document_type=document_type,
            department=department,
            issue_year=issue_year,
            file_sha256=file_hash,
            metadata_hash=meta_hash,
        )

    row = Document(
        public_document_id=public_id,
        institution_id=actor.institution_id,
        holder_name=holder_name,
        holder_email=holder_email.strip().lower() if holder_email and holder_email.strip() else None,
        document_type=document_type,
        department=department,
        issue_year=issue_year,
        grade_class=grade_class,
        evidence_type=evidence_type,
        document_metadata=clean_metadata,
        status=status,
        expires_at=expires_at,
        qr_code_path=qr_path,
        file_object_key=object_key,
        file_sha256=file_hash,
        file_hash_checked_at=datetime.now(timezone.utc).replace(tzinfo=None) if file_hash else None,
        file_hash_check_failed_at=None,
        stamped_pdf_key=stamped_pdf_key,
        custom_id_agreed_at=custom_id_agreed_at if uses_custom_id else None,
        student_id=student_id,
        signature=signature,
        created_by=actor.id,
    )

    db.add(row)
    write_audit_log(
        db,
        action="document.create",
        target_type="document",
        target_id=public_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"institution_id": str(actor.institution_id), "status": status.value},
    )
    if commit:
        db.commit()
        db.refresh(row)
        if status == DocumentStatus.active:
            row_student = getattr(row, "student", None)
            row_holder_email = getattr(row, "holder_email", None)
            student_email = getattr(row_student, "email", None) if row_student else None
            target_email = row_holder_email or student_email
            if target_email:
                import threading
                def _send_registered_notice(**kwargs):
                    try:
                        send_document_registered_student_notice(**kwargs)
                    except Exception as exc:
                        logger.error("Failed to send document registered notice: %s", exc)
                threading.Thread(
                    target=_send_registered_notice,
                    kwargs={
                        "holder_name": row.holder_name,
                        "to_email": target_email,
                        "public_document_id": row.public_document_id,
                        "institution_name": actor.institution.name,
                        "document_type": row.document_type,
                    },
                    daemon=True,
                ).start()
    else:
        db.flush()
    return row


def approve_document_record(db: Session, actor: User, public_document_id: str) -> Document:
    if actor.role != UserRole.institution_admin:
        raise HTTPException(status_code=403, detail="Only institution admins can approve documents")

    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.institution_id == actor.institution_id
    ).first()

    if not row:
        raise HTTPException(status_code=404, detail="Document not found")

    if row.status != DocumentStatus.pending_approval:
        raise HTTPException(status_code=400, detail="Document is not pending approval")

    # Set status to active
    row.status = DocumentStatus.active

    # Generate QR bytes dynamically
    verify_url = f"{settings.VERIFY_BASE_URL}/{quote(row.public_document_id, safe='')}"
    qr_bytes = generate_qr_bytes(verify_url)
    row.qr_code_path = f"{_safe_storage_id(row.public_document_id)}_qr.png"

    # Generate stamped PDF if original file exists in storage
    if row.file_object_key:
        storage_backend = storage()
        try:
            content = storage_backend.read(row.file_object_key)
            safe_file_id = _safe_storage_id(row.public_document_id)
            stamped_bytes = embed_qr_in_pdf(content, qr_bytes, row.public_document_id)
            stamped_pdf_key = f"{safe_file_id}_stamped.pdf"
            storage_backend.save(f"stamped/{stamped_pdf_key}", stamped_bytes)
            row.stamped_pdf_key = stamped_pdf_key
        except Exception:
            row.stamped_pdf_key = None

    # Calculate canonical metadata hash
    meta_hash = metadata_canonical_hash(row.document_metadata or {})

    # Sign the document
    row.signature = sign_document_for_institution(
        db=db,
        institution=actor.institution,
        public_document_id=row.public_document_id,
        holder_name=row.holder_name,
        document_type=row.document_type,
        department=row.department,
        issue_year=row.issue_year,
        file_sha256=row.file_sha256,
        metadata_hash=meta_hash,
    )

    row.last_modified_at = datetime.now(timezone.utc).replace(tzinfo=None)
    row.last_modified_by = actor.id

    write_audit_log(
        db,
        action="document.approve",
        target_type="document",
        target_id=row.public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"institution_id": str(actor.institution_id)},
    )

    db.commit()

    row_student = getattr(row, "student", None)
    row_holder_email = getattr(row, "holder_email", None)
    student_email = getattr(row_student, "email", None) if row_student else None
    target_email = row_holder_email or student_email
    if target_email:
        import threading
        def _send_approved_notice(**kwargs):
            try:
                send_document_registered_student_notice(**kwargs)
            except Exception as exc:
                logger.error("Failed to send document approved notice: %s", exc)
        threading.Thread(
            target=_send_approved_notice,
            kwargs={
                "holder_name": row.holder_name,
                "to_email": target_email,
                "public_document_id": row.public_document_id,
                "institution_name": row.institution.name,
                "document_type": row.document_type,
            },
            daemon=True,
        ).start()

    return row


def revoke_document_record(db: Session, actor: User, public_document_id: str, reason: str) -> Document:
    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.institution_id != actor.institution_id:
        raise HTTPException(status_code=403, detail="Cannot revoke another institution document")
    if row.status == DocumentStatus.revoked:
        raise HTTPException(status_code=400, detail="Document is already revoked")
    if not reason.strip():
        raise HTTPException(status_code=400, detail="Revocation reason is required")

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    row.status = DocumentStatus.revoked
    row.revoke_reason = reason.strip()
    row.revoked_at = now
    row.last_modified_at = now
    row.last_modified_by = actor.id
    write_audit_log(
        db,
        action="document.revoke",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"reason": reason.strip()},
    )
    db.commit()

    # Notify the document holder if their email is registered
    holder_email = row.holder_email or (row.student.email if row.student else None)
    if holder_email:
        import threading
        def _send_revoked_notice(**kwargs):
            try:
                send_document_revoked_holder_notice(**kwargs)
            except Exception as exc:
                logger.error("Failed to send document revoked notice: %s", exc)
        threading.Thread(
            target=_send_revoked_notice,
            kwargs={
                "holder_name": row.holder_name,
                "to_email": holder_email,
                "public_document_id": public_document_id,
                "institution_name": row.institution.name,
                "reason": reason.strip(),
            },
            daemon=True,
        ).start()

    return row


def resolve_dispute_record(
    db: Session,
    public_document_id: str,
    actor: User,
    resolution_note: str = "",
) -> Document:
    from app.models.enums import DocumentStatus
    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status != DocumentStatus.disputed:
        raise HTTPException(status_code=400, detail="Document is not disputed")
    row.status = DocumentStatus.active
    row.last_modified_at = datetime.now(timezone.utc).replace(tzinfo=None)
    row.last_modified_by = actor.id
    write_audit_log(
        db,
        action="document.dispute_resolved",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"resolution_note": resolution_note.strip() or "Resolved by super admin"},
    )
    db.commit()
    return row


def dispute_document_record(
    db: Session,
    public_document_id: str,
    contact_email: str | None = None,
    actor_role: str = "public",
) -> Document:
    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status == DocumentStatus.disputed:
        raise HTTPException(status_code=400, detail="This document has already been disputed")
    if row.status != DocumentStatus.revoked:
        raise HTTPException(status_code=400, detail="Only revoked documents can be disputed")

    row.status = DocumentStatus.disputed
    write_audit_log(
        db,
        action="document.dispute",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=None,
        actor_role=actor_role,
        metadata={"public_document_id": public_document_id, "contact_email": contact_email},
    )
    db.commit()

    import threading
    def _send_disputed_notice(**kwargs):
        try:
            send_document_disputed_institution_notice(**kwargs)
        except Exception as exc:
            logger.error("Failed to send document disputed notice: %s", exc)
    threading.Thread(
        target=_send_disputed_notice,
        kwargs={
            "institution_name": row.institution.name,
            "to_email": row.institution.official_email,
            "public_document_id": public_document_id,
            "holder_name": row.holder_name,
        },
        daemon=True,
    ).start()

    return row
