import re
from pathlib import Path
from datetime import datetime, timezone
from urllib.parse import quote

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.document_id import generate_public_document_id
from app.services.evidence_metadata import metadata_canonical_hash, validate_metadata
from app.services.file_integrity import sha256_bytes
from app.services.pdf_embed import embed_qr_in_pdf
from app.services.qr import generate_qr_image
from app.services.signing import sign_document_for_institution
from app.services.storage import storage
from app.services.text_sanitizer import sanitize_text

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
) -> Document:
    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="User must belong to an institution")

    if not actor.institution or actor.institution.status != InstitutionStatus.approved:
        raise HTTPException(status_code=403, detail="Institution is not approved")

    holder_name = sanitize_text(holder_name)
    document_type = sanitize_text(document_type).upper()
    department = sanitize_text(department)
    grade_class = sanitize_text(grade_class) if grade_class else None

    # Check duplicate data — same holder, type, department, year at this institution
    existing = db.query(Document).filter(
        Document.institution_id == actor.institution_id,
        Document.holder_name.ilike(holder_name),
        Document.document_type == document_type,
        Document.department.ilike(department),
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

    file_hash = None
    object_key = None
    stamped_pdf_key = None
    storage_backend = storage()

    verify_url = f"{settings.VERIFY_BASE_URL}/{quote(public_id, safe='')}"
    qr_path = generate_qr_image(public_id, verify_url, settings.QR_DIR)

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

        # Embed QR into the PDF and save stamped version
        try:
            qr_full_path = str(Path(settings.QR_DIR) / qr_path)
            stamped_bytes = embed_qr_in_pdf(content, qr_full_path, public_id)
            stamped_pdf_key = f"{safe_file_id}_stamped.pdf"
            storage_backend.save(f"stamped/{stamped_pdf_key}", stamped_bytes)
        except Exception:
            stamped_pdf_key = None

    row = Document(
        public_document_id=public_id,
        institution_id=actor.institution_id,
        holder_name=holder_name,
        document_type=document_type,
        department=department,
        issue_year=issue_year,
        grade_class=grade_class,
        evidence_type=evidence_type,
        document_metadata=clean_metadata,
        status=DocumentStatus.active,
        expires_at=expires_at,
        qr_code_path=qr_path,
        file_object_key=object_key,
        file_sha256=file_hash,
        stamped_pdf_key=stamped_pdf_key,
        custom_id_agreed_at=custom_id_agreed_at if uses_custom_id else None,
        student_id=student_id,
        signature=sign_document_for_institution(
            db=db,
            institution=actor.institution,
            public_document_id=public_id,
            holder_name=holder_name,
            document_type=document_type,
            department=department,
            issue_year=issue_year,
            file_sha256=file_hash,
            metadata_hash=meta_hash,
        ),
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
        metadata={"institution_id": str(actor.institution_id)},
    )
    if commit:
        db.commit()
        db.refresh(row)
    else:
        db.flush()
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

    row.status = DocumentStatus.revoked
    row.revoke_reason = reason.strip()
    row.revoked_at = datetime.now(timezone.utc)
    row.last_modified_at = datetime.now(timezone.utc)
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
    return row


def dispute_document_record(db: Session, public_document_id: str) -> Document:
    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status != DocumentStatus.revoked:
        raise HTTPException(status_code=400, detail="Only revoked documents can be disputed")

    row.status = DocumentStatus.disputed
    write_audit_log(
        db,
        action="document.dispute",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=None,
        actor_role="public",
        metadata={"public_document_id": public_document_id},
    )
    db.commit()
    return row
