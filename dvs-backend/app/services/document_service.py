import logging
import re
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
    send_document_pending_approval_admin_notice,
    send_document_revoked_holder_notice,
)
from app.services.document_register import issuance_metadata
from app.services.evidence_metadata import metadata_canonical_hash, validate_metadata
from app.services.file_integrity import sha256_bytes
from app.services.image_pdf import ensure_pdf_bytes, stored_pdf_name
from app.services.institution_guards import require_operational_institution
from app.services.pdf_embed import embed_qr_in_pdf
from app.services.qr import generate_qr_bytes
from app.services.signing import (
    freeze_credential_snapshot,
    sign_document_for_institution,
)
from app.services.stats_cache import invalidate_institution_stats
from app.services.storage import storage
from app.services.text_sanitizer import normalize_for_matching, sanitize_text
from app.services.upload_validation import read_upload_bytes, require_visible_content, validate_pdf_content
from app.services.verify_cache import invalidate_verify_cache

CUSTOM_DOCUMENT_ID_PATTERN = re.compile(r"^[A-Za-z0-9\-_/]+$")


def _invalidate_document_read_caches(public_document_id: str, institution_id) -> None:
    """Drop short-lived verify + aggregate caches after document mutations."""
    invalidate_verify_cache(public_document_id)
    if institution_id is not None:
        invalidate_institution_stats(str(institution_id))


def _check_state_transition(current: DocumentStatus, target: DocumentStatus) -> None:
    """
    D01 — Explicit credential state machine.
    Enforce valid transitions and prevent illegal jumps (e.g., revoked -> active).
    """
    valid_transitions = {
        DocumentStatus.pending_approval: {DocumentStatus.active},
        DocumentStatus.active: {DocumentStatus.revoked, DocumentStatus.expired},
        DocumentStatus.revoked: {DocumentStatus.disputed},
        DocumentStatus.expired: set(),
        DocumentStatus.disputed: {DocumentStatus.active, DocumentStatus.revoked},
    }
    
    if target not in valid_transitions.get(current, set()):
        raise HTTPException(
            status_code=400, 
            detail=f"Invalid document state transition from {current.name} to {target.name}."
        )


def _document_institution_id(row) -> str | None:
    institution_id = getattr(row, "institution_id", None)
    if institution_id is not None:
        return institution_id
    institution = getattr(row, "institution", None)
    return getattr(institution, "id", None) if institution is not None else None


def list_documents_for_actor(db: Session, actor: User) -> list[Document]:
    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="User must belong to an institution")

    return (
        db.query(Document)
        .filter(Document.institution_id == actor.institution_id, Document.deleted_at.is_(None))
        .order_by(Document.created_at.desc())
        .all()
    )


def _safe_storage_id(document_id: str) -> str:
    # Slashes are valid registry IDs. Lossy replacement made A/B and A_B
    # overwrite the same source/stamped objects, even across institutions.
    import hashlib
    safe = re.sub(r"[^A-Za-z0-9\-_]", "_", document_id)
    if safe != document_id:
        return f"{safe}.{hashlib.sha256(document_id.encode()).hexdigest()}"
    return safe


def _stamp_pdf_or_raise(
    *,
    content: bytes,
    qr_bytes: bytes,
    public_id: str,
    storage_backend,
    safe_file_id: str,
    position: str = "bottom_right",
) -> tuple[str, str]:
    """Create the official stamped PDF or fail — never silently skip stamping."""
    stamped_pdf_key = f"{safe_file_id}_stamped.pdf"
    stamped_object_key = f"stamped/{stamped_pdf_key}"
    try:
        stamped_bytes = embed_qr_in_pdf(content, qr_bytes, public_id, position=position)
        storage_backend.save(stamped_object_key, stamped_bytes)
        return stamped_pdf_key, sha256_bytes(stamped_bytes)
    except Exception as exc:
        try:
            storage_backend.delete(stamped_object_key)
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            logger.error("Unable to remove failed stamped PDF artifact (%s)", type(exc).__name__)
        logger.exception("Stamped PDF generation failed for %s", public_id)
        raise HTTPException(
            status_code=422,
            detail=(
                "Failed to generate the official stamped PDF with QR code. "
                "Please upload a valid, readable PDF file and try again."
            ),
        ) from exc


# Words the document routes use after an id. An id that contains one as a whole path segment would be read as that
# action ("ACME/pdf" would be taken for the PDF of "ACME"), so it could never be verified or managed.
RESERVED_ID_SEGMENTS = frozenset({
    "pdf", "qr", "pin", "otp", "request", "verify", "confirm-holder", "history", "download", "revoke",
    "approve", "reissue", "dispute", "source-file", "student", "revoke-decision", "dispute-decision", "reject",
    "withdraw", "bulk", "stats", "export", "allowance", "verifications", "audit-logs", "reports",
})


def _check_custom_document_id(db: Session, actor: User, public_id: str) -> None:
    segments = public_id.split("/")
    if any(segment in {"", ".", ".."} for segment in segments):
        raise HTTPException(
            status_code=422,
            detail="Custom Document ID cannot start or end with a slash, or contain empty parts",
        )
    reserved = sorted({seg for seg in segments if seg.lower() in RESERVED_ID_SEGMENTS})
    if reserved:
        raise HTTPException(
            status_code=422,
            detail=f"Custom Document ID cannot contain the reserved word '{reserved[0]}'. Choose a different ID.",
        )
    # An id that opens with a different institution's code reads as that institution's document.
    from app.models.institution import Institution

    lead = re.split(r"[-_/]", public_id, maxsplit=1)[0].upper()
    own_code = (getattr(actor.institution, "code", "") or "").upper()
    if lead and lead != own_code and db.query(Institution.id).filter(
        func.upper(Institution.code) == lead, Institution.id != actor.institution_id,
    ).first():
        raise HTTPException(
            status_code=422,
            detail="This Document ID starts with another institution's code. Use your own code or a different ID.",
        )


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
    _check_custom_document_id(db, actor, public_id)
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
    storage_artifacts: list[str] | None = None,
    shared_source_of: frozenset[str] | None = None,
) -> Document:
    """``shared_source_of``: ids issued from this same file earlier in the same batch.

    One certificate may be deliberately issued to several people. Only those siblings are
    ignored by the duplicate-PDF check; a file registered earlier is still refused.
    """
    require_operational_institution(actor)

    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="User must belong to an institution")

    if not actor.institution or actor.institution.status != InstitutionStatus.approved:
        raise HTTPException(status_code=403, detail="Institution is not approved")

    from app.services.billing_service import assert_can_issue_document
    from app.services.trial_service import (
        atomic_increment_document_count,
        check_issuance_permitted,
    )

    assert_can_issue_document(db, actor.institution_id)
    if actor.institution:
        check_issuance_permitted(actor.institution)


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

    # D07: Explicit credential identity (no name heuristics).
    # Replace fuzzy name matching with explicit student_id or holder_email scope.
    existing = None
    if student_id:
        existing = db.query(Document).filter(
            Document.institution_id == actor.institution_id,
            Document.student_id == student_id,
            Document.document_type == document_type,
            Document.department.ilike(department),
            Document.issue_year == issue_year,
            Document.deleted_at.is_(None),
            Document.status.in_([DocumentStatus.active, DocumentStatus.pending_approval]),
        ).first()
    elif holder_email:
        existing = db.query(Document).filter(
            Document.institution_id == actor.institution_id,
            Document.holder_email == holder_email,
            Document.document_type == document_type,
            Document.department.ilike(department),
            Document.issue_year == issue_year,
            Document.deleted_at.is_(None),
            Document.status.in_([DocumentStatus.active, DocumentStatus.pending_approval]),
        ).first()

    if not existing and not student_id and not holder_email:
        # Two different people can share a name, so a name must never block someone who has a
        # student or email of their own. Strict fallback: if no explicit identity is given, we enforce exact 
        # (normalized) string matching on active/pending documents to prevent duplicate issuance.
        existing = db.query(Document).filter(
            Document.institution_id == actor.institution_id,
            func.lower(func.trim(Document.holder_name)) == normalized_holder_name,
            Document.document_type == document_type,
            func.lower(func.trim(Document.department)) == normalized_department,
            Document.issue_year == issue_year,
            Document.deleted_at.is_(None),
            Document.status.in_([DocumentStatus.active, DocumentStatus.pending_approval]),
        ).first()

    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"An active document for this student with the same type, department and year already exists. Document ID: {existing.public_document_id}"
        )

    uses_custom_id = bool(custom_document_id and custom_document_id.strip())

    # Resolve QR position from metadata or institution default
    effective_metadata = dict(document_metadata or {})
    if "qr_position" not in effective_metadata or not effective_metadata["qr_position"]:
        effective_metadata["qr_position"] = getattr(actor.institution, "default_qr_position", "bottom_right") or "bottom_right"

    # Validate and clean metadata
    clean_metadata = validate_metadata(evidence_type, effective_metadata)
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

    has_source_file = source_file is not None

    # Maker-Checker Flow: default status to pending_approval for registrars, active for admins.
    # Record-only registrations stay pending because active records require a stamped PDF.
    status = DocumentStatus.active
    if actor.role == UserRole.registrar or not has_source_file:
        status = DocumentStatus.pending_approval

    file_hash = None
    object_key = None
    stamped_pdf_key = None
    stamped_hash = None
    storage_backend = storage()
    content = None

    if source_file:
        content = ensure_pdf_bytes(read_upload_bytes(source_file))  # a JPG or PNG becomes a PDF
        validate_pdf_content(content)
        require_visible_content(content)
        file_hash = sha256_bytes(content)

    # Check duplicate PDF — same file already registered by this institution
    if file_hash:
        existing_pdf = db.query(Document).filter(
            Document.institution_id == actor.institution_id,
            Document.file_sha256 == file_hash,
            Document.deleted_at.is_(None),
        ).first()
        if existing_pdf and existing_pdf.public_document_id in (shared_source_of or ()):
            # Only a sibling from this same batch matched: look for any other copy.
            existing_pdf = db.query(Document).filter(
                Document.institution_id == actor.institution_id,
                Document.file_sha256 == file_hash,
                Document.deleted_at.is_(None),
                Document.public_document_id.notin_(shared_source_of),
            ).first()
        if existing_pdf:
            raise HTTPException(
                status_code=409,
                detail=f"This exact PDF file has already been registered. Document ID: {existing_pdf.public_document_id}"
            )

        source_filename = stored_pdf_name(source_file.filename)
        object_key = f"{safe_file_id}_original_{source_filename}"
        if storage_artifacts is not None:
            storage_artifacts.append(object_key)
        storage_backend.save(object_key, content)

    # Signature logic if active immediately (institution_admin)
    # PIN generation removed — OTP via email is used instead
    signature = None
    credential_snapshot = None
    snapshot_version = None
    qr_path = "pending"

    if status == DocumentStatus.active:
        # Generate QR code dynamically in-memory and stamp PDF
        verify_url = f"{settings.VERIFY_BASE_URL}/{quote(public_id, safe='')}"
        qr_bytes = generate_qr_bytes(verify_url)
        qr_path = f"{safe_file_id}_qr.png"

        stamped_pdf_key, stamped_hash = _stamp_pdf_or_raise(
            content=content,
            qr_bytes=qr_bytes,
            public_id=public_id,
            storage_backend=storage_backend,
            safe_file_id=safe_file_id,
            position=clean_metadata.get("qr_position", "bottom_right"),
        )
        if storage_artifacts is not None:
            storage_artifacts.append(f"stamped/{stamped_pdf_key}")

        academic_records = []
        if student_id:
            from app.models.student import Student
            student = db.query(Student).filter(
                Student.id == student_id,
                Student.institution_id == actor.institution_id,
            ).first()
            if student and student.academic_records:
                academic_records = [
                    {
                        "course_code": r.course_code,
                        "course_name": r.course_name,
                        "credits": r.credits,
                        "grade": r.grade,
                        "score": r.score,
                        "semester": r.semester,
                        "academic_year": r.academic_year,
                    }
                    for r in sorted(student.academic_records, key=lambda r: (r.academic_year or "", r.course_name))
                ]

        # T03 — Freeze the certified claim set at issuance time so that later edits
        # to student records or document metadata cannot silently alter what the
        # signature binds.  Consistent with the approve_document_record path.
        credential_snapshot = freeze_credential_snapshot(
            public_document_id=public_id,
            holder_name=holder_name,
            document_type=document_type,
            department=department,
            issue_year=issue_year,
            grade_class=grade_class,
            evidence_type=evidence_type or "full_transcript",
            expires_at=expires_at,
            stamped_file_sha256=stamped_hash,
            file_sha256=file_hash,
            metadata_hash=meta_hash,
            institution_code=actor.institution.code,
            academic_records=academic_records,
        )
        snapshot_version = 2

        # Sign the official stamped credential hash (not the pre-stamp upload).
        signature = sign_document_for_institution(
            db=db,
            institution=actor.institution,
            public_document_id=public_id,
            holder_name=holder_name,
            document_type=document_type,
            department=department,
            issue_year=issue_year,
            file_sha256=stamped_hash,
            metadata_hash=meta_hash,
            credential_snapshot=credential_snapshot,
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
        stamped_file_sha256=stamped_hash,
        custom_id_agreed_at=custom_id_agreed_at if uses_custom_id else None,
        student_id=student_id,
        signature=signature,
        credential_snapshot=credential_snapshot,
        snapshot_version=snapshot_version,
        created_by=actor.id,
    )

    if status == DocumentStatus.active and not stamped_hash:
        raise HTTPException(
            status_code=422,
            detail="This document cannot be activated without an official stamped PDF.",
        )

    db.add(row)
    if actor.institution and status == DocumentStatus.active:
        atomic_increment_document_count(db, actor.institution)
    write_audit_log(
        db,
        action="document.create",
        target_type="document",
        target_id=public_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"institution_id": str(actor.institution_id), "status": status.value, **issuance_metadata(signature)},
    )
    if commit:
        try:
            db.commit()
            db.refresh(row)
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            db.rollback()
            for key in (object_key, f"stamped/{stamped_pdf_key}" if stamped_pdf_key else None):
                if key:
                    try:
                        storage_backend.delete(key)
                    except Exception as e:
                        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
                        pass
            raise
        invalidate_institution_stats(str(actor.institution_id) if actor.institution_id else None)
        if status == DocumentStatus.active:
            row_student = getattr(row, "student", None)
            row_holder_email = getattr(row, "holder_email", None)
            student_email = getattr(row_student, "email", None) if row_student else None
            target_email = row_holder_email or student_email
            if target_email:
                _queue_issued_notice(
                    db,
                    holder_name=row.holder_name,
                    to_email=target_email,
                    public_document_id=row.public_document_id,
                    institution_name=actor.institution.name,
                    document_type=row.document_type,
                )
        elif status == DocumentStatus.pending_approval:
            # Notify institution admin that a registrar submitted a document awaiting review
            inst_email = getattr(actor.institution, "official_email", None)
            if inst_email:
                import threading
                dashboard_url = f"{settings.VERIFY_BASE_URL.replace('/verify', '')}/dashboard/documents/pending"
                def _send_pending_notice(**kwargs):
                    try:
                        send_document_pending_approval_admin_notice(**kwargs)
                    except Exception as exc:
                        logger.error("Failed to send pending approval notice to admin: %s", exc)
                threading.Thread(
                    target=_send_pending_notice,
                    kwargs={
                        "institution_name": actor.institution.name,
                        "to_email": inst_email,
                        "holder_name": row.holder_name,
                        "document_type": row.document_type,
                        "public_document_id": row.public_document_id,
                        "submitted_by_email": getattr(actor, "email", "Unknown User"),
                        "dashboard_url": dashboard_url,
                    },
                    daemon=True,
                ).start()
    else:
        db.flush()
    return row


from fastapi import BackgroundTasks


def approve_document_record(
    db: Session,
    actor: User,
    public_document_id: str,
    *,
    commit: bool = True,
    background_tasks: BackgroundTasks = None,
    admin_reason: str | None = None,
) -> Document:
    require_operational_institution(actor)
    is_super_admin = actor.role == UserRole.super_admin
    if actor.role not in {UserRole.institution_admin, UserRole.super_admin}:
        raise HTTPException(status_code=403, detail="Only institution admins can approve documents")
    if is_super_admin and (not admin_reason or not 3 <= len(admin_reason.strip()) <= 500):
        raise HTTPException(status_code=400, detail="An approval reason of 3 to 500 characters is required")

    filters = [Document.public_document_id == public_document_id, Document.deleted_at.is_(None)]
    if not is_super_admin:
        filters.append(Document.institution_id == actor.institution_id)
    row = db.query(Document).filter(*filters).with_for_update().first()

    if not row:
        raise HTTPException(status_code=404, detail="Document not found")

    if row.status != DocumentStatus.pending_approval:
        raise HTTPException(status_code=400, detail="Document is not pending approval")
        
    from app.models.institution import Institution
    inst_row = db.query(Institution).filter(
        Institution.id == row.institution_id
    ).with_for_update().first()
    
    if not inst_row:
        raise HTTPException(status_code=403, detail="Institution not found")
    if is_super_admin and inst_row.status != InstitutionStatus.approved:
        raise HTTPException(status_code=403, detail="Institution must be approved before issuing documents")
    if is_super_admin and not inst_row.terms_agreed_at:
        raise HTTPException(status_code=403, detail="Institution must accept the terms before issuing documents")
        
    from app.services.billing_service import assert_can_issue_document
    assert_can_issue_document(db, inst_row.id)
    from app.services.trial_service import check_issuance_permitted
    check_issuance_permitted(inst_row)
        
    _check_state_transition(row.status, DocumentStatus.active)

    if not is_super_admin and row.created_by and row.created_by == actor.id:
        raise HTTPException(
            status_code=403,
            detail="You cannot approve a document you created. Ask another institution admin.",
        )

    if not row.file_object_key:
        raise HTTPException(
            status_code=422,
            detail="Cannot approve: the original PDF file is missing from this document record.",
        )

    storage_backend = storage()
    if not row.file_sha256:
        raise HTTPException(status_code=409, detail="Original PDF has no registered integrity hash. Attach and review the source PDF before approval.")
    try:
        content = storage_backend.read(row.file_object_key)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Document storage is temporarily unavailable.") from exc
    if sha256_bytes(content) != row.file_sha256:
        raise HTTPException(status_code=409, detail="Original PDF integrity check failed. The stored file has changed since registration.")
    validate_pdf_content(content)
    require_visible_content(content)

    verify_url = f"{settings.VERIFY_BASE_URL}/{quote(row.public_document_id, safe='')}"
    qr_bytes = generate_qr_bytes(verify_url)
    row.qr_code_path = f"{_safe_storage_id(row.public_document_id)}_qr.png"

    meta = row.document_metadata or {}
    qr_pos = meta.get("qr_position") or getattr(row.institution, "default_qr_position", "bottom_right") or "bottom_right"

    safe_file_id = _safe_storage_id(row.public_document_id)
    stamped_pdf_key, stamped_hash = _stamp_pdf_or_raise(
        content=content,
        qr_bytes=qr_bytes,
        public_id=row.public_document_id,
        storage_backend=storage_backend,
        safe_file_id=safe_file_id,
        position=qr_pos,
    )
    row.stamped_pdf_key = stamped_pdf_key
    row.stamped_file_sha256 = stamped_hash

    meta_hash = metadata_canonical_hash(row.document_metadata or {})

    academic_records = []
    if row.student and row.student.academic_records:
        academic_records = [
            {
                "course_code": r.course_code,
                "course_name": r.course_name,
                "credits": r.credits,
                "grade": r.grade,
                "score": r.score,
                "semester": r.semester,
                "academic_year": r.academic_year,
            }
            for r in sorted(row.student.academic_records, key=lambda r: (r.academic_year or "", r.course_name))
        ]

    # T03 — Freeze the certified claim set at approval time so that later edits
    # to student records or document metadata do not silently change what the
    # signature binds.  The snapshot is stored alongside the signature in the
    # same DB row and the same commit, so they are always consistent.
    row.credential_snapshot = freeze_credential_snapshot(
        public_document_id=row.public_document_id,
        holder_name=row.holder_name,
        document_type=row.document_type,
        department=row.department,
        issue_year=row.issue_year,
        grade_class=getattr(row, "grade_class", None),
        evidence_type=getattr(row, "evidence_type", None) or "full_transcript",
        expires_at=getattr(row, "expires_at", None),
        stamped_file_sha256=stamped_hash,
        file_sha256=getattr(row, "file_sha256", None),
        metadata_hash=meta_hash,
        institution_code=inst_row.code,
        academic_records=academic_records,
    )
    row.snapshot_version = 2

    # Sign the official stamped credential hash (not the pre-stamp upload).
    row.signature = sign_document_for_institution(
        db=db,
        institution=inst_row,
        public_document_id=row.public_document_id,
        holder_name=row.holder_name,
        document_type=row.document_type,
        department=row.department,
        issue_year=row.issue_year,
        file_sha256=stamped_hash,
        metadata_hash=meta_hash,
        credential_snapshot=row.credential_snapshot,
    )

    row.status = DocumentStatus.active
    from app.services.trial_service import atomic_increment_document_count
    atomic_increment_document_count(db, inst_row)

    row.last_modified_at = datetime.now(timezone.utc).replace(tzinfo=None)
    row.last_modified_by = actor.id

    write_audit_log(
        db,
        action="admin.document.force_approve" if is_super_admin else "document.approve",
        target_type="document",
        target_id=row.public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={
            "institution_id": str(row.institution_id),
            **({"reason": admin_reason.strip()} if is_super_admin else {}),
            **issuance_metadata(row.signature),
        },
    )

    if commit:
        try:
            db.commit()
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            db.rollback()
            if stamped_pdf_key:
                try:
                    storage_backend.delete(f"stamped/{stamped_pdf_key}")
                except Exception as e:
                    import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
                    pass
            raise
        _invalidate_document_read_caches(
            row.public_document_id, _document_institution_id(row) or actor.institution_id
        )
        _notify_holder_document_approved(row, background_tasks=background_tasks)
    else:
        db.flush()

    return row


def attach_source_pdf_to_pending_document(
    db: Session,
    actor: User,
    public_document_id: str,
    source_file: UploadFile,
    *,
    commit: bool = True,
) -> Document:
    require_operational_institution(actor)
    if actor.role not in {UserRole.institution_admin, UserRole.registrar}:
        raise HTTPException(status_code=403, detail="Your role cannot attach document PDFs")

    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.institution_id == actor.institution_id,
        Document.deleted_at.is_(None),
    ).first()

    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status != DocumentStatus.pending_approval:
        raise HTTPException(status_code=400, detail="PDFs can only be attached to pending documents")
    if row.stamped_pdf_key:
        raise HTTPException(status_code=400, detail="This document already has a stamped PDF")

    content = ensure_pdf_bytes(read_upload_bytes(source_file))  # a JPG or PNG becomes a PDF
    validate_pdf_content(content)
    require_visible_content(content)
    file_hash = sha256_bytes(content)

    existing_pdf = db.query(Document).filter(
        Document.institution_id == actor.institution_id,
        Document.file_sha256 == file_hash,
        Document.id != row.id,
        Document.deleted_at.is_(None),
    ).first()
    if existing_pdf:
        raise HTTPException(
            status_code=409,
            detail=f"This exact PDF file has already been registered. Document ID: {existing_pdf.public_document_id}",
        )

    safe_file_id = _safe_storage_id(public_document_id)
    source_filename = stored_pdf_name(source_file.filename)
    object_key = f"{safe_file_id}_original_{source_filename}"
    storage().save(object_key, content)

    row.file_object_key = object_key
    row.file_sha256 = file_hash
    row.file_hash_checked_at = datetime.now(timezone.utc).replace(tzinfo=None)
    row.file_hash_check_failed_at = None
    row.last_modified_at = datetime.now(timezone.utc).replace(tzinfo=None)
    row.last_modified_by = actor.id

    write_audit_log(
        db,
        action="document.attach_source_pdf",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"institution_id": str(actor.institution_id)},
    )

    if commit:
        try:
            db.commit()
            db.refresh(row)
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            db.rollback()
            if object_key:
                try:
                    storage().delete(object_key)
                except Exception as e:
                    import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
                    pass
            raise
        _invalidate_document_read_caches(
            row.public_document_id, _document_institution_id(row) or actor.institution_id
        )
    else:
        db.flush()
    return row


def _queue_issued_notice(db: Session, **kwargs) -> None:
    """Queue the holder's "issued" email on the durable outbox (retried until delivered). Never fails the caller."""
    from app.services.outbox_service import queue_document_issued_notice

    try:
        queue_document_issued_notice(db, **kwargs)
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.error("Could not queue the document issued notice (%s)", type(exc).__name__)


def _notify_holder_document_approved(row: Document, background_tasks: BackgroundTasks = None) -> None:
    from sqlalchemy.orm import object_session

    row_student = getattr(row, "student", None)
    row_holder_email = getattr(row, "holder_email", None)
    student_email = getattr(row_student, "email", None) if row_student else None
    target_email = row_holder_email or student_email
    if not target_email:
        return
    session = object_session(row)
    if session is None:
        return
    _queue_issued_notice(
        session,
        holder_name=row.holder_name,
        to_email=target_email,
        public_document_id=row.public_document_id,
        institution_name=row.institution.name,
        document_type=row.document_type,
    )


MAX_BULK_APPROVE = 50


def approve_documents_bulk(
    db: Session,
    actor: User,
    public_document_ids: list[str],
) -> dict:
    """Approve many pending documents safely, one nested transaction each."""
    require_operational_institution(actor)
    if actor.role != UserRole.institution_admin:
        raise HTTPException(status_code=403, detail="Only institution admins can approve documents")

    # Preserve order, drop blanks and duplicates. More than the cap is an error,
    # not a silent cut, so a caller cannot think the extra ids were approved.
    seen: set[str] = set()
    ordered: list[str] = []
    for raw in public_document_ids:
        pid = (raw or "").strip()
        if not pid or pid in seen:
            continue
        seen.add(pid)
        ordered.append(pid)

    if not ordered:
        raise HTTPException(status_code=400, detail="No document IDs provided")
    if len(ordered) > MAX_BULK_APPROVE:
        raise HTTPException(
            status_code=400,
            detail=(
                f"At most {MAX_BULK_APPROVE} documents can be approved at once. "
                f"This request has {len(ordered)}. Send them in groups of {MAX_BULK_APPROVE}."
            ),
        )

    approved: list[dict] = []
    failed: list[dict] = []

    for public_document_id in ordered:
        try:
            with db.begin_nested():
                row = approve_document_record(
                    db, actor, public_document_id, commit=False
                )
            approved.append(
                {
                    "public_document_id": row.public_document_id,
                    "holder_name": row.holder_name,
                    "status": row.status.value,
                }
            )
        except HTTPException as exc:
            failed.append(
                {
                    "public_document_id": public_document_id,
                    "error": str(exc.detail),
                }
            )
        except Exception as exc:
            failed.append(
                {
                    "public_document_id": public_document_id,
                    "error": str(exc),
                }
            )

    db.commit()

    for item in approved:
        row = (
            db.query(Document)
            .filter(Document.public_document_id == item["public_document_id"])
            .first()
        )
        if row:
            _invalidate_document_read_caches(
                row.public_document_id, _document_institution_id(row) or actor.institution_id
            )
            _notify_holder_document_approved(row)

    return {
        "total": len(ordered),
        "approved_count": len(approved),
        "failed_count": len(failed),
        "approved": approved,
        "failed": failed,
    }


def revoke_document_record(db: Session, actor: User, public_document_id: str, reason: str) -> Document:
    require_operational_institution(actor)
    from app.services.user_access import get_effective_role

    if get_effective_role(db, actor) == UserRole.registrar:
        # Issuing needs a second person; withdrawing a live credential does too.
        raise HTTPException(
            status_code=403,
            detail="Registrars request a revocation and an institution admin approves it.",
        )
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.deleted_at.is_(None),
    ).with_for_update().first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if actor.role != UserRole.super_admin and row.institution_id != actor.institution_id:
        # Same answer as a missing document, so another institution cannot confirm it exists.
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status == DocumentStatus.revoked:
        raise HTTPException(status_code=400, detail="Document is already revoked")
    if not reason.strip():
        raise HTTPException(status_code=400, detail="Revocation reason is required")

    _check_state_transition(row.status, DocumentStatus.revoked)

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    row.status = DocumentStatus.revoked
    row.revoke_reason = reason.strip()
    row.revoked_at = now
    row.last_modified_at = now
    row.last_modified_by = actor.id
    # Whoever revoked it, any open request is now answered.
    row.revoke_requested_at = None
    row.revoke_requested_by = None
    row.revoke_request_reason = None
    write_audit_log(
        db,
        action="admin.document.revoke" if actor.role == UserRole.super_admin else "document.revoke",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"reason": reason.strip(), "institution_id": str(row.institution_id)},
    )
    db.commit()
    _invalidate_document_read_caches(public_document_id, _document_institution_id(row))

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


def _institution_document_for_update(db: Session, actor: User, public_document_id: str) -> Document:
    """Lock one of the actor's own institution's documents; anything else looks like a missing document."""
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.institution_id == actor.institution_id,
        Document.deleted_at.is_(None),
    ).with_for_update().first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    return row


def reject_pending_document_record(db: Session, actor: User, public_document_id: str, reason: str) -> tuple[Document, str]:
    """Take a submission that is waiting for approval out of the queue.

    An institution admin rejects any waiting submission (the registrar is told why); a registrar withdraws their
    own. The record is removed rather than approved, so nothing is stamped, signed or counted against the plan.
    It stays in the database, marked deleted, so the audit trail still has the whole story. Returns the record
    and "rejected" or "withdrawn".
    """
    from app.services.user_access import get_effective_role

    require_operational_institution(actor)
    clean_reason = sanitize_text(reason or "").strip()
    if len(clean_reason) < 3:
        raise HTTPException(status_code=400, detail="A reason is required")
    row = _institution_document_for_update(db, actor, public_document_id)
    if row.status != DocumentStatus.pending_approval:
        raise HTTPException(status_code=400, detail="Only a document waiting for approval can be rejected or withdrawn")

    is_admin = get_effective_role(db, actor) == UserRole.institution_admin
    if not is_admin and row.created_by != actor.id:
        raise HTTPException(status_code=403, detail="You can only withdraw your own submissions")

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    outcome = "rejected" if is_admin else "withdrawn"
    row.deleted_at = now
    row.deleted_by = str(actor.id)
    row.modification_reason = clean_reason
    row.last_modified_at = now
    row.last_modified_by = actor.id
    write_audit_log(
        db,
        action=f"document.{outcome}",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"reason": clean_reason, "institution_id": str(row.institution_id), "created_by": str(row.created_by)},
    )
    if is_admin and row.created_by != actor.id:
        creator = db.query(User).filter(User.id == row.created_by).first()
        if creator is not None and getattr(creator, "email", None):
            from app.services.email_service import document_rejected_notice
            from app.services.outbox_service import queue_transactional_email

            subject, body = document_rejected_notice(public_document_id, row.holder_name, clean_reason)
            queue_transactional_email(
                db, recipient=creator.email, subject=subject, body=body,
                metadata={"type": "document_rejected", "public_document_id": public_document_id},
            )
    db.commit()
    _invalidate_document_read_caches(public_document_id, _document_institution_id(row))
    return row, outcome


def institution_admin_recipients(db: Session, institution) -> list[str]:
    """Where to send something an institution admin must act on: the institution's own mailbox and every
    active admin account, once each. The mailbox alone can go unread, and a second admin never saw it."""
    addresses: dict[str, None] = {}
    official = (getattr(institution, "official_email", None) or "").strip().lower()
    if official:
        addresses[official] = None
    admins = (
        db.query(User.email)
        .filter(
            User.institution_id == institution.id,
            User.role == UserRole.institution_admin,
            User.is_active.is_(True),
            User.deleted_at.is_(None),
        )
        .all()
    )
    for (email,) in admins:
        if email and email.strip():
            addresses[email.strip().lower()] = None
    return list(addresses)


def request_revoke_document_record(db: Session, actor: User, public_document_id: str, reason: str) -> Document:
    """A registrar asks for a revocation. The credential is left untouched until an admin decides."""
    require_operational_institution(actor)
    clean_reason = sanitize_text(reason or "").strip()
    if not clean_reason:
        raise HTTPException(status_code=400, detail="Revocation reason is required")
    row = _institution_document_for_update(db, actor, public_document_id)
    if row.revoke_requested_at is not None:
        raise HTTPException(status_code=409, detail="A revocation request for this document is already waiting for an admin")
    if row.status == DocumentStatus.revoked:
        raise HTTPException(status_code=400, detail="Document is already revoked")
    _check_state_transition(row.status, DocumentStatus.revoked)

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    row.revoke_requested_at = now
    row.revoke_requested_by = actor.id
    row.revoke_request_reason = clean_reason
    write_audit_log(
        db,
        action="document.revoke_requested",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"reason": clean_reason, "institution_id": str(row.institution_id)},
    )
    inst = getattr(actor, "institution", None)
    if inst is not None:
        from app.services.email_service import revoke_request_admin_notice
        from app.services.outbox_service import queue_transactional_email

        subject, body = revoke_request_admin_notice(
            institution_name=inst.name,
            public_document_id=public_document_id,
            holder_name=row.holder_name,
            requested_by_email=getattr(actor, "email", "a registrar"),
            reason=clean_reason,
            dashboard_url=f"{settings.VERIFY_BASE_URL.replace('/verify', '')}/dashboard/documents/pending",
        )
        for recipient in institution_admin_recipients(db, inst):
            queue_transactional_email(
                db,
                recipient=recipient,
                subject=subject,
                body=body,
                metadata={"type": "revoke_request", "public_document_id": public_document_id},
            )
    db.commit()
    return row


def decide_revoke_request_record(
    db: Session,
    actor: User,
    public_document_id: str,
    approve: bool,
    note: str | None = None,
) -> Document:
    """An institution admin approves (the credential is revoked) or declines (it stays valid) a registrar's request."""
    require_operational_institution(actor)
    from app.services.user_access import get_effective_role

    if get_effective_role(db, actor) != UserRole.institution_admin:
        raise HTTPException(status_code=403, detail="Only an institution admin can decide a revocation request")
    row = _institution_document_for_update(db, actor, public_document_id)
    if row.revoke_requested_at is None:
        raise HTTPException(status_code=400, detail="There is no open revocation request for this document")

    clean_note = sanitize_text(note or "").strip() or None
    requester_id = row.revoke_requested_by
    holder_name = row.holder_name
    if approve:
        reason = row.revoke_request_reason or clean_note or "Revocation approved"
        write_audit_log(
            db,
            action="document.revoke_request_approved",
            target_type="document",
            target_id=public_document_id,
            actor_user_id=actor.id,
            actor_role=actor.role.value,
            metadata={"note": clean_note, "requested_by": str(requester_id)},
        )
        row = revoke_document_record(db, actor, public_document_id, reason)
    else:
        row.revoke_requested_at = None
        row.revoke_requested_by = None
        row.revoke_request_reason = None
        write_audit_log(
            db,
            action="document.revoke_request_declined",
            target_type="document",
            target_id=public_document_id,
            actor_user_id=actor.id,
            actor_role=actor.role.value,
            metadata={"note": clean_note, "requested_by": str(requester_id)},
        )
        db.commit()

    requester = db.query(User).filter(User.id == requester_id).first() if requester_id else None
    if requester is not None and getattr(requester, "email", None):
        from app.services.email_service import revoke_request_decision_notice
        from app.services.outbox_service import queue_transactional_email

        subject, body = revoke_request_decision_notice(public_document_id, holder_name, approve, clean_note)
        queue_transactional_email(
            db,
            recipient=requester.email,
            subject=subject,
            body=body,
            metadata={"type": "revoke_request_decision", "public_document_id": public_document_id},
        )
        db.commit()
    return row


def resolve_dispute_record(
    db: Session,
    public_document_id: str,
    actor: User,
    resolution_note: str = "",
) -> Document:
    from app.models.enums import DocumentStatus
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.deleted_at.is_(None),
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status != DocumentStatus.disputed:
        raise HTTPException(status_code=400, detail="Document is not disputed")
        
    _check_state_transition(row.status, DocumentStatus.active)
    
    row.status = DocumentStatus.active
    row.revoke_reason = None
    row.revoked_at = None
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
    _invalidate_document_read_caches(public_document_id, _document_institution_id(row))
    return row


def decide_dispute_record(
    db: Session,
    actor: User,
    public_document_id: str,
    uphold: bool,
    note: str | None = None,
) -> Document:
    """Decide a holder's dispute of a revocation: reinstate the document, or uphold the revocation.

    The institution that revoked the document is the one that can judge the dispute, so an institution admin
    decides their own. A super admin can decide any dispute. The holder is told the outcome by email.
    """
    from app.services.user_access import get_effective_role

    is_platform_admin = actor.role == UserRole.super_admin
    if not is_platform_admin:
        require_operational_institution(actor)
        if get_effective_role(db, actor) != UserRole.institution_admin:
            raise HTTPException(status_code=403, detail="Only an institution admin can decide a dispute")

    query = db.query(Document).filter(Document.public_document_id == public_document_id, Document.deleted_at.is_(None))
    if not is_platform_admin:
        query = query.filter(Document.institution_id == actor.institution_id)
    row = query.with_for_update().first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status != DocumentStatus.disputed:
        raise HTTPException(status_code=400, detail="This document is not under dispute")

    target = DocumentStatus.revoked if uphold else DocumentStatus.active
    _check_state_transition(row.status, target)
    clean_note = sanitize_text(note or "").strip() or None
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    row.status = target
    if not uphold:
        row.revoke_reason = None
        row.revoked_at = None
    row.last_modified_at = now
    row.last_modified_by = actor.id
    write_audit_log(
        db,
        action="document.dispute_upheld" if uphold else "document.dispute_reinstated",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"note": clean_note, "institution_id": str(row.institution_id)},
    )
    holder_emails = _holder_emails_for_document(row)
    if holder_emails:
        from app.services.email_service import dispute_outcome_holder_notice
        from app.services.outbox_service import queue_transactional_email

        subject, body = dispute_outcome_holder_notice(
            public_document_id, row.holder_name, row.institution.name, reinstated=not uphold, note=clean_note,
        )
        for address in sorted(holder_emails):
            queue_transactional_email(
                db, recipient=address, subject=subject, body=body,
                metadata={"type": "dispute_outcome", "public_document_id": public_document_id},
            )
    db.commit()
    _invalidate_document_read_caches(public_document_id, _document_institution_id(row))
    return row


def _holder_emails_for_document(row: Document) -> set[str]:
    """Collect normalized holder contact emails linked to a document."""
    emails: set[str] = set()
    if row.holder_email and row.holder_email.strip():
        emails.add(row.holder_email.strip().lower())
    student = getattr(row, "student", None)
    if student and getattr(student, "email", None) and student.email.strip():
        emails.add(student.email.strip().lower())
    return emails


def _validate_dispute_contact_email(row: Document, contact_email: str | None) -> None:
    if not contact_email or not str(contact_email).strip():
        raise HTTPException(status_code=400, detail="Contact email is required to dispute a document")

    normalized = str(contact_email).strip().lower()
    holder_emails = _holder_emails_for_document(row)
    if not holder_emails:
        raise HTTPException(
            status_code=403,
            detail="This document has no holder email on record. Contact the issuing institution to dispute this revocation.",
        )
    if normalized not in holder_emails:
        raise HTTPException(
            status_code=403,
            detail="Contact email does not match the document holder on record.",
        )


def dispute_document_record(
    db: Session,
    public_document_id: str,
    contact_email: str | None = None,
    actor_role: str = "public",
) -> Document:
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.deleted_at.is_(None),
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status == DocumentStatus.disputed:
        raise HTTPException(status_code=400, detail="This document has already been disputed")
    if row.status != DocumentStatus.revoked:
        raise HTTPException(status_code=400, detail="Only revoked documents can be disputed")

    _check_state_transition(row.status, DocumentStatus.disputed)
    _validate_dispute_contact_email(row, contact_email)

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
    _invalidate_document_read_caches(public_document_id, _document_institution_id(row))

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


def reissue_document_record(
    db: Session,
    actor: User,
    original_public_document_id: str,
    reason: str,
    holder_name: str | None = None,
    department: str | None = None,
    grade_class: str | None = None,
    issue_year: int | None = None,
    document_type: str | None = None,
    source_file: UploadFile | None = None,
    custom_document_id: str | None = None,
    document_metadata: dict | None = None,
    commit: bool = True,
) -> Document:
    """
    D05: Explicit, audited correction/reissue flow for documents.
    Preserves cryptographic audit provenance while superseding prior flawed records.
    """
    require_operational_institution(actor)
    if actor.role not in (UserRole.institution_admin, UserRole.registrar):
        raise HTTPException(status_code=403, detail="Only institution admin or registrar can reissue documents")
    if not reason or not reason.strip():
        raise HTTPException(status_code=400, detail="Reissue/correction reason is required")

    orig = db.query(Document).filter(
        Document.public_document_id == original_public_document_id,
        Document.institution_id == actor.institution_id,
        Document.deleted_at.is_(None),
    ).first()
    if not orig:
        raise HTTPException(status_code=404, detail="Original document not found in your institution")

    if orig.status not in (DocumentStatus.active, DocumentStatus.revoked):
        raise HTTPException(
            status_code=400,
            detail=f"Only active or revoked documents can be reissued (current status: {orig.status.value})",
        )

    # If original was active, supersede and revoke it with explicit audit trail
    if orig.status == DocumentStatus.active:
        orig.status = DocumentStatus.revoked
        orig.revoke_reason = f"Superseded by correction/reissue: {reason.strip()}"
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        orig.revoked_at = now
        orig.last_modified_at = now
        orig.last_modified_by = actor.id
        write_audit_log(
            db,
            action="document.revoke_for_reissue",
            target_type="document",
            target_id=orig.public_document_id,
            actor_user_id=actor.id,
            actor_role=actor.role.value,
            metadata={"reason": reason.strip()},
        )
        _invalidate_document_read_caches(orig.public_document_id, orig.institution_id)

    # Prepare merged metadata with provenance tracking
    merged_meta = dict(orig.document_metadata or {})
    if document_metadata:
        merged_meta.update(document_metadata)
    merged_meta["reissue_of"] = orig.public_document_id
    merged_meta["reissue_reason"] = reason.strip()

    final_holder_name = holder_name if (holder_name and holder_name.strip()) else orig.holder_name
    final_department = department if (department and department.strip()) else orig.department
    final_grade_class = grade_class if grade_class is not None else orig.grade_class
    final_issue_year = issue_year if issue_year else orig.issue_year
    final_document_type = document_type if (document_type and document_type.strip()) else orig.document_type
    final_student_id = orig.student_id
    final_holder_email = orig.holder_email

    # Create new document record
    new_doc = create_document_record(
        db=db,
        actor=actor,
        holder_name=final_holder_name,
        document_type=final_document_type,
        department=final_department,
        issue_year=final_issue_year,
        grade_class=final_grade_class,
        source_file=source_file,
        commit=False,
        custom_document_id=custom_document_id,
        student_id=final_student_id,
        evidence_type=orig.evidence_type,
        document_metadata=merged_meta,
        holder_email=final_holder_email,
    )

    write_audit_log(
        db,
        action="document.reissue",
        target_type="document",
        target_id=new_doc.public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={
            "original_document_id": orig.public_document_id,
            "new_document_id": new_doc.public_document_id,
            "reason": reason.strip(),
        },
    )

    if commit:
        db.commit()
        db.refresh(new_doc)
        _invalidate_document_read_caches(new_doc.public_document_id, new_doc.institution_id)

    return new_doc
