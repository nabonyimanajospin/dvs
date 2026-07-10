import csv
import io
import re
from datetime import date, datetime, timezone
from email_validator import EmailNotValidError, validate_email
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.config import settings
from app.core.database import get_db
from app.core.responses import success_response
from app.models.document import Document
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.common import ApiResponse, StatusResponse
from app.schemas.document import DocumentListPage, DocumentOut
from app.services.document_service import (
    create_document_record,
    dispute_document_record,
    list_documents_for_actor,
    revoke_document_record,
    approve_document_record,
)
from app.services.email_service import send_document_registered_student_notice
from app.services.rate_limit import InMemoryRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter

router = APIRouter()
_dispute_limiter = (
    RedisRateLimiter(max_requests=3, window_seconds=3600)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=3, window_seconds=3600)
)

REQUIRED_COLUMNS = {"holder_name", "document_type", "department", "issue_year"}
ALLOWED_DOCUMENT_TYPES = {"DEG", "TRN", "CRS", "LIC", "CRT"}


def _bulk_result(total: int, registered: list[dict], failed: list[dict]) -> dict:
    return {
        "total": total,
        "registered_count": len(registered),
        "failed_count": len(failed),
        "registered": registered,
        "failed": failed,
    }


def _friendly_bulk_error(detail: object) -> str:
    message = str(detail)
    if "already exists" not in message:
        return message

    parts = message.split("Document ID:")
    existing_id = parts[1].strip() if len(parts) > 1 else ""
    if not existing_id:
        return "Already registered"
    return f"Already registered - existing ID: {existing_id}"


def _has_custom_id(value: str | None) -> bool:
    return bool(value and value.strip())


def _normalize_optional_email(value: str | None, field_name: str = "email") -> str | None:
    if not value or not value.strip():
        return None
    try:
        return validate_email(value.strip(), check_deliverability=False).normalized.lower()
    except EmailNotValidError as exc:
        raise HTTPException(status_code=400, detail=f"{field_name} is invalid") from exc


def _parse_custom_id_agreement(value: str | None) -> datetime:
    if not value or not value.strip():
        raise HTTPException(
            status_code=400,
            detail="You must agree to the custom ID terms before using a custom Document ID.",
        )
    try:
        normalized = value.strip().replace("Z", "+00:00")
        parsed = datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid custom ID agreement timestamp") from exc
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
    return parsed


@router.get("/stats")
def get_institution_document_stats(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    from app.models.enums import DocumentStatus
    base = db.query(Document).filter(Document.institution_id == actor.institution_id)
    return success_response(
        data={
            "total": base.count(),
            "active": base.filter(Document.status == DocumentStatus.active).count(),
            "revoked": base.filter(Document.status == DocumentStatus.revoked).count(),
            "disputed": base.filter(Document.status == DocumentStatus.disputed).count(),
            "pending_approval": base.filter(Document.status == DocumentStatus.pending_approval).count(),
            "expired": base.filter(Document.status == DocumentStatus.expired).count(),
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/verifications")
def list_institution_verification_logs(
    request: Request,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    from app.models.logs import VerificationLog
    from sqlalchemy import func
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    from app.services.verification_service import OUTCOME_VERIFIED, OUTCOME_NOT_FOUND, OUTCOME_REVOKED
    institution_doc_ids = select(Document.public_document_id).where(Document.institution_id == actor.institution_id)
    base_query = db.query(VerificationLog).filter(VerificationLog.public_document_id.in_(institution_doc_ids))
    rows = base_query.order_by(VerificationLog.checked_at.desc()).offset(safe_offset).limit(safe_limit).all()
    
    # Single query to fetch outcome counts
    summary_q = (
        db.query(VerificationLog.outcome, func.count(VerificationLog.id))
        .filter(VerificationLog.public_document_id.in_(institution_doc_ids))
        .group_by(VerificationLog.outcome)
        .all()
    )
    counts = dict(summary_q)
    verified = counts.get(OUTCOME_VERIFIED, 0)
    not_found = counts.get(OUTCOME_NOT_FOUND, 0)
    revoked = counts.get(OUTCOME_REVOKED, 0)
    total = sum(counts.values())

    return success_response(
        data={
            "total": total,
            "limit": safe_limit,
            "offset": safe_offset,
            "summary": {"total": total, "verified": verified, "not_found": not_found, "revoked": revoked},
            "items": [
                {
                    "document_id": v.public_document_id,
                    "outcome": v.outcome,
                    "ip": v.requester_ip,
                    "checked_at": v.checked_at.isoformat(),
                }
                for v in rows
            ],
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/audit-logs/export")
def export_institution_audit_logs(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin)),
):
    from app.models.logs import AuditLog
    from app.models.institution import Institution
    from app.models.user import User as UserModel
    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    inst_code = inst.code if inst else "institution"
    institution_user_ids = select(UserModel.id).where(UserModel.institution_id == actor.institution_id)
    doc_ids = select(Document.public_document_id).where(Document.institution_id == actor.institution_id)
    rows = (
        db.query(AuditLog)
        .filter(
            or_(
                AuditLog.target_id.in_(doc_ids),
                AuditLog.actor_user_id.in_(institution_user_ids),
            )
        )
        .order_by(AuditLog.created_at.desc())
        .limit(5000)
        .all()
    )
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["id", "created_at", "actor_role", "action", "target_type", "target_id", "chain_hash"])
    for row in rows:
        writer.writerow([
            row.id,
            row.created_at.isoformat(),
            row.actor_role or "",
            row.action,
            row.target_type,
            row.target_id or "",
            row.chain_hash or "",
        ])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=dvs_audit_logs_{inst_code}.csv"},
    )


@router.get("/audit-logs")
def list_institution_audit_logs(
    request: Request,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    from app.models.logs import AuditLog
    from app.models.user import User as UserModel
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    institution_user_ids = select(UserModel.id).where(UserModel.institution_id == actor.institution_id)
    doc_ids = select(Document.public_document_id).where(Document.institution_id == actor.institution_id)
    base_query = db.query(AuditLog).filter(
        or_(
            AuditLog.target_id.in_(doc_ids),
            AuditLog.actor_user_id.in_(institution_user_ids),
        )
    )
    total = base_query.count()
    rows = base_query.order_by(AuditLog.created_at.desc()).offset(safe_offset).limit(safe_limit).all()
    return success_response(
        data={
            "total": total,
            "limit": safe_limit,
            "offset": safe_offset,
            "items": [
                {
                    "id": row.id,
                    "actor_role": row.actor_role,
                    "action": row.action,
                    "target_type": row.target_type,
                    "target_id": row.target_id,
                    "metadata_json": row.metadata_json,
                    "created_at": row.created_at.isoformat(),
                    "chain_hash": row.chain_hash,
                }
                for row in rows
            ],
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("", response_model=ApiResponse[DocumentListPage])
def list_documents(
    request: Request,
    search: str | None = None,
    status: str | None = None,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    query = db.query(Document).filter(Document.institution_id == actor.institution_id)

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            Document.holder_name.ilike(term)
            | Document.department.ilike(term)
            | Document.document_type.ilike(term)
            | Document.public_document_id.ilike(term)
        )

    if status and status.strip():
        from app.models.enums import DocumentStatus
        try:
            status_value = DocumentStatus(status.strip())
        except ValueError as exc:
            allowed = ", ".join(item.value for item in DocumentStatus)
            raise HTTPException(status_code=400, detail=f"Invalid status. Must be one of: {allowed}") from exc
        query = query.filter(Document.status == status_value)

    total = query.count()
    rows = query.order_by(Document.created_at.desc()).offset(safe_offset).limit(safe_limit).all()
    data = [
        {
            "id": str(row.id),
            "public_document_id": row.public_document_id,
            "holder_name": row.holder_name,
            "document_type": row.document_type,
            "department": row.department,
            "issue_year": row.issue_year,
            "grade_class": row.grade_class,
            "status": row.status.value,
            "created_at": row.created_at.isoformat(),
            "stamped_pdf_key": getattr(row, "stamped_pdf_key", None),
        }
        for row in rows
    ]
    return success_response(
        data={"total": total, "limit": safe_limit, "offset": safe_offset, "items": data},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("", response_model=ApiResponse[DocumentOut])
def create_document(
    request: Request,
    holder_name: str = Form(..., max_length=200),
    document_type: str = Form(...),
    department: str = Form(...),
    issue_year: int = Form(..., ge=1900),
    grade_class: str | None = Form(default=None),
    holder_email: str | None = Form(default=None),
    expires_at: str | None = Form(default=None),
    custom_document_id: str | None = Form(default=None),
    custom_id_agreed_at: str | None = Form(default=None),
    student_id: str | None = Form(default=None),
    evidence_type: str | None = Form(default=None),
    document_metadata: str | None = Form(default=None),
    source_file: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    import json as _json
    current_year = date.today().year
    if issue_year > current_year:
        raise HTTPException(status_code=400, detail=f"Issue year cannot be in the future. Current year is {current_year}")

    # Enforce file size limit — 20 MB max
    if source_file and source_file.size and source_file.size > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="PDF file is too large. Maximum allowed size is 20 MB.")

    parsed_custom_id_agreed_at = None
    if _has_custom_id(custom_document_id):
        parsed_custom_id_agreed_at = _parse_custom_id_agreement(custom_id_agreed_at)

    parsed_expires_at = None
    if expires_at and expires_at.strip():
        try:
            parsed_expires_at = datetime.fromisoformat(expires_at.strip().replace("Z", "+00:00")).replace(tzinfo=None)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid expiry date format")
        if parsed_expires_at.date() < date(issue_year, 1, 1):
            raise HTTPException(status_code=400, detail="Expiry date cannot be before the issue year")

    from uuid import UUID as _UUID
    parsed_student_id = None
    if student_id and student_id.strip():
        try:
            parsed_student_id = _UUID(student_id.strip())
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid student ID format")

    parsed_metadata: dict = {}
    if document_metadata and document_metadata.strip():
        try:
            parsed_metadata = _json.loads(document_metadata)
            if not isinstance(parsed_metadata, dict):
                raise ValueError
        except (ValueError, _json.JSONDecodeError):
            raise HTTPException(status_code=400, detail="document_metadata must be a valid JSON object")

    # Use institution default_evidence_type if caller did not supply one
    resolved_evidence_type = (
        evidence_type.strip()
        if evidence_type and evidence_type.strip()
        else getattr(actor.institution, "default_evidence_type", "full_transcript") or "full_transcript"
    )

    row = create_document_record(
        db=db,
        actor=actor,
        holder_name=holder_name,
        document_type=document_type,
        department=department,
        issue_year=issue_year,
        grade_class=grade_class,
        expires_at=parsed_expires_at,
        source_file=source_file,
        custom_document_id=custom_document_id,
        custom_id_agreed_at=parsed_custom_id_agreed_at,
        student_id=parsed_student_id,
        evidence_type=resolved_evidence_type,
        document_metadata=parsed_metadata,
        holder_email=_normalize_optional_email(holder_email, "holder_email"),
    )
    return success_response(
        data={
            "id": str(row.id),
            "public_document_id": row.public_document_id,
            "holder_name": row.holder_name,
            "document_type": row.document_type,
            "department": row.department,
            "issue_year": row.issue_year,
            "grade_class": row.grade_class,
            "status": row.status.value,
            "qr_code_path": row.qr_code_path,
            "qr_public_url": f"/api/v1/verification/{quote(row.public_document_id, safe='')}/qr" if row.status.value == "active" else None,
            "stamped_pdf_url": f"/assets/stamped/{row.stamped_pdf_key}" if getattr(row, "stamped_pdf_key", None) else None,
            "created_at": row.created_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/bulk/template")
def download_csv_template():
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["holder_name", "document_type", "department", "issue_year", "grade_class", "evidence_type", "custom_id", "holder_email", "student_number"])
    writer.writerow(["Jean Pierre Habimana", "DEG", "Computer Science", "2026", "First Class Honors", "full_transcript", "", "jean@example.com", "22001234"])
    writer.writerow(["Marie Claire Uwase", "TRN", "Data Science", "2026", "", "training_record", "", "", "22001235"])
    writer.writerow(["Eric Nshimiyimana", "CRT", "Cybersecurity", "2025", "Distinction", "completion", "AUCA/2025/CYB/001", "eric@example.com", ""])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=dvs_bulk_template.csv"},
    )


@router.post("/bulk")
def bulk_register_documents(
    request: Request,
    csv_file: UploadFile = File(...),
    terms_agreed: str = Form(default="false"),
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    content = csv_file.file.read().decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(content))
    request_id = getattr(request.state, "request_id", None)

    if not reader.fieldnames:
        return success_response(
            data=_bulk_result(0, [], [{"row": 0, "error": "CSV file is empty or has no headers"}]),
            request_id=request_id,
        )

    missing = REQUIRED_COLUMNS - {f.strip().lower() for f in reader.fieldnames}
    if missing:
        return success_response(
            data=_bulk_result(0, [], [{"row": 0, "error": f"Missing required columns: {', '.join(sorted(missing))}"}]),
            request_id=request_id,
        )

    failed: list[dict] = []
    parsed_rows: list[dict] = []
    seen_in_file = set()
    current_year = date.today().year

    for row_number, raw_row in enumerate(reader, start=1):
        row = {
            key.strip().lower(): (value or "").strip()
            for key, value in raw_row.items()
            if key is not None
        }
        holder_name = row.get("holder_name", "")
        document_type = row.get("document_type", "").upper()
        department = row.get("department", "")
        issue_year_text = row.get("issue_year", "")
        grade_class = row.get("grade_class") or None
        custom_id = row.get("custom_id") or None
        evidence_type_csv = row.get("evidence_type", "").strip() or None
        holder_email_csv = row.get("holder_email", "").strip() or None

        if not holder_name:
            failed.append({"row": row_number, "error": "holder_name is required"})
            continue
        if not document_type:
            failed.append({"row": row_number, "error": "document_type is required"})
            continue
        if document_type not in ALLOWED_DOCUMENT_TYPES:
            allowed = ", ".join(sorted(ALLOWED_DOCUMENT_TYPES))
            failed.append({"row": row_number, "error": f"document_type must be one of: {allowed}"})
            continue
        if not department:
            failed.append({"row": row_number, "error": "department is required"})
            continue
        if not issue_year_text.isdigit():
            failed.append({"row": row_number, "error": f"issue_year must be a number, got '{issue_year_text}'"})
            continue

        issue_year = int(issue_year_text)
        if issue_year < 1900:
            failed.append({"row": row_number, "error": "issue_year cannot be before 1900"})
            continue
        if issue_year > current_year:
            failed.append({"row": row_number, "error": f"Issue year cannot be in the future. Current year is {current_year}"})
            continue
        if grade_class and len(grade_class) > 80:
            failed.append({"row": row_number, "error": "grade_class cannot be longer than 80 characters"})
            continue
        try:
            holder_email_csv = _normalize_optional_email(holder_email_csv, "holder_email")
        except HTTPException:
            failed.append({"row": row_number, "error": "holder_email is invalid"})
            continue
        if custom_id and terms_agreed.lower() != "true":
            failed.append({
                "row": row_number,
                "error": "You must agree to the custom ID terms before using custom IDs in bulk registration.",
            })
            continue

        duplicate_key = (
            holder_name.casefold(),
            document_type,
            department.casefold(),
            issue_year,
        )
        if duplicate_key in seen_in_file:
            failed.append({"row": row_number, "error": "Duplicate document in this CSV batch"})
            continue
        if custom_id and custom_id in {item["custom_document_id"] for item in parsed_rows if item["custom_document_id"]}:
            failed.append({"row": row_number, "error": "Duplicate custom Document ID in this CSV batch"})
            continue

        seen_in_file.add(duplicate_key)
        parsed_rows.append(
            {
                "row": row_number,
                "holder_name": holder_name,
                "document_type": document_type,
                "department": department,
                "issue_year": issue_year,
                "grade_class": grade_class,
                "custom_document_id": custom_id,
                "evidence_type": evidence_type_csv,
                "holder_email": holder_email_csv,
                "student_number": row.get("student_number", "").strip() or None,
            }
        )

    total_rows = len(parsed_rows) + len(failed)

    registered: list[dict] = []
    emails_to_send: list[dict] = []
    for parsed in parsed_rows:
        db.begin_nested()
        try:
            student_id = None
            if parsed.get("student_number"):
                from app.models.student import Student
                student = db.query(Student).filter(
                    Student.student_number == parsed["student_number"],
                    Student.institution_id == actor.institution_id
                ).first()
                if not student:
                    # Auto-create basic student profile if they do not exist yet
                    student = Student(
                        institution_id=actor.institution_id,
                        student_number=parsed["student_number"],
                        full_name=parsed["holder_name"],
                        email=parsed.get("holder_email"),
                        program=parsed["department"],
                        department=parsed["department"],
                        created_by=actor.id,
                    )
                    db.add(student)
                    db.flush()  # Generate student.id
                student_id = student.id

            doc = create_document_record(
                db=db,
                actor=actor,
                holder_name=parsed["holder_name"],
                document_type=parsed["document_type"],
                department=parsed["department"],
                issue_year=parsed["issue_year"],
                grade_class=parsed["grade_class"],
                source_file=None,
                commit=False,
                custom_document_id=parsed["custom_document_id"],
                custom_id_agreed_at=datetime.now(timezone.utc).replace(tzinfo=None)
                if parsed["custom_document_id"]
                else None,
                evidence_type=parsed.get("evidence_type") or getattr(actor.institution, "default_evidence_type", "full_transcript") or "full_transcript",
                holder_email=parsed.get("holder_email"),
                student_id=student_id,
            )
            registered.append(
                {
                    "row": parsed["row"],
                    "holder_name": doc.holder_name,
                    "document_type": doc.document_type,
                    "department": doc.department,
                    "issue_year": doc.issue_year,
                    "grade_class": doc.grade_class,
                    "public_document_id": doc.public_document_id,
                    "qr_public_url": f"/api/v1/verification/{quote(doc.public_document_id, safe='')}/qr" if doc.status.value == "active" else None,
                    "status": doc.status.value,
                }
            )
            if doc.status.value == "active":
                doc_student = getattr(doc, "student", None)
                doc_holder_email = getattr(doc, "holder_email", None)
                student_email = getattr(doc_student, "email", None) if doc_student else None
                target_email = doc_holder_email or student_email
                if target_email:
                    emails_to_send.append({
                        "holder_name": doc.holder_name,
                        "to_email": target_email,
                        "public_document_id": doc.public_document_id,
                        "institution_name": actor.institution.name,
                        "document_type": doc.document_type,
                    })
        except HTTPException as exc:
            db.rollback()
            failed.append({"row": parsed["row"], "error": _friendly_bulk_error(exc.detail)})
        except Exception as exc:
            db.rollback()
            failed.append({"row": parsed["row"], "error": str(exc)})

    if registered:
        db.commit()
        for mail in emails_to_send:
            import threading
            threading.Thread(
                target=send_document_registered_student_notice,
                kwargs=mail,
                daemon=True,
            ).start()

    return success_response(
        data=_bulk_result(total_rows, registered, sorted(failed, key=lambda x: x["row"])),
        request_id=request_id,
    )


@router.get("/{public_document_id:path}/download")
def download_stamped_pdf(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    if not re.match(r"^[A-Za-z0-9\-_/]+$", public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")
    row = db.query(Document).filter_by(
        public_document_id=public_document_id,
        institution_id=actor.institution_id,
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if not row.stamped_pdf_key:
        raise HTTPException(status_code=404, detail="No stamped PDF available for this document")
    from app.services.storage import storage as _storage
    try:
        pdf_bytes = _storage().read(f"stamped/{row.stamped_pdf_key}")
    except Exception:
        raise HTTPException(status_code=404, detail="Stamped PDF file not found")
    from fastapi.responses import Response as _Response
    return _Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{public_document_id}_verified.pdf"'},
    )


@router.post("/{public_document_id:path}/revoke", response_model=ApiResponse[StatusResponse])
def revoke_document(
    public_document_id: str,
    request: Request,
    reason: str = Form(default=""),
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    row = revoke_document_record(db=db, actor=actor, public_document_id=public_document_id, reason=reason)
    return success_response(
        data={"status": row.status.value, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


class _DisputeBody(BaseModel):
    contact_email: EmailStr
    token: str | None = None


@router.post("/{public_document_id:path}/dispute", response_model=ApiResponse[StatusResponse])
def dispute_document(
    public_document_id: str,
    request: Request,
    body: _DisputeBody,
    db: Session = Depends(get_db),
):
    # Rate limit disputes: max 3 per IP per hour to prevent abuse
    client_ip = request.client.host if request.client else "unknown"
    dispute_key = f"dispute:{client_ip}"
    if not _dispute_limiter.allow_request(dispute_key):
        raise HTTPException(
            status_code=429,
            detail="Too many dispute requests. Please try again later.",
        )
    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")

    from app.services.verification_service import document_requires_proof_unlock
    from app.services.otp_service import validate_proof_access_token
    if document_requires_proof_unlock(row) and not validate_proof_access_token(public_document_id, body.token):
        raise HTTPException(
            status_code=403,
            detail="Disputing this document requires a valid verification code.",
        )

    row = dispute_document_record(db=db, public_document_id=public_document_id, contact_email=body.contact_email)
    return success_response(
        data={"status": row.status.value, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/{public_document_id:path}/approve", response_model=ApiResponse[DocumentOut])
def approve_document(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin)),
):
    from urllib.parse import quote
    row = approve_document_record(db=db, actor=actor, public_document_id=public_document_id)
    return success_response(
        data={
            "id": str(row.id),
            "public_document_id": row.public_document_id,
            "holder_name": row.holder_name,
            "document_type": row.document_type,
            "department": row.department,
            "issue_year": row.issue_year,
            "grade_class": row.grade_class,
            "status": row.status.value,
            "qr_code_path": row.qr_code_path,
            "qr_public_url": f"/api/v1/verification/{quote(row.public_document_id, safe='')}/qr",
            "stamped_pdf_url": f"/assets/stamped/{row.stamped_pdf_key}" if getattr(row, "stamped_pdf_key", None) else None,
            "created_at": row.created_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )
