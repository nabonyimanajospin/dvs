import csv
import io
import json
import logging
import re
from datetime import date, datetime, timezone
from urllib.parse import quote
from uuid import UUID

from email_validator import EmailNotValidError, validate_email
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field, ValidationError
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.clock import local_today, utc_today
from app.api.deps import require_compliant_roles
from app.core.config import settings
from app.core.cookies import PROOF_ACCESS_COOKIE
from app.core.database import get_db
from app.core.responses import success_response
from app.models.document import Document
from app.models.enums import DocumentStatus, UserRole
from app.models.user import User
from app.schemas.common import ApiResponse, StatusResponse
from app.schemas.document import DocumentListPage, DocumentOut
from app.services.bulk_document_service import (
    ALLOWED_DOCUMENT_TYPES,
    MAX_BULK_CSV_BYTES,
    MAX_BULK_ROWS,
    MAX_ZIP_BYTES,
    bulk_result,
    load_pdfs_from_zip,
    parse_bulk_csv,
    register_bulk_documents,
    sanitize_csv_cell,
)
from app.services.certificate_batch_service import (
    collect_certificate_pdfs,
    load_people,
    propose_matches,
    rows_from_assignments,
)
from app.services.document_service import (
    approve_document_record,
    approve_documents_bulk,
    attach_source_pdf_to_pending_document,
    create_document_record,
    dispute_document_record,
    reissue_document_record,
    decide_dispute_record,
    decide_revoke_request_record,
    reject_pending_document_record,
    request_revoke_document_record,
    revoke_document_record,
)
from app.services import holder_access
from app.services.rate_limit import InMemoryRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter
from app.api.exports import check_file_format as _check_file_format
from app.api.exports import table_download as _table_download
from app.services.search_text import LIKE_ESCAPE, like_contains
from app.services.storage import stamped_asset_url

router = APIRouter()
logger = logging.getLogger(__name__)
_dispute_limiter = (
    RedisRateLimiter(max_requests=3, window_seconds=3600)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=3, window_seconds=3600)
)

def _normalize_optional_email(value: str | None, field_name: str = "email") -> str | None:
    if not value or not value.strip():
        return None
    try:
        return validate_email(value.strip(), check_deliverability=False).normalized.lower()
    except EmailNotValidError as exc:
        raise HTTPException(status_code=400, detail=f"{field_name} is invalid") from exc


def _has_custom_id(value: str | None) -> bool:
    return bool(value and value.strip())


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


EXPORT_ROW_LIMIT = 10000


def _audit_data_access(db: Session, actor: User, action: str, target_id: str | None, **metadata) -> None:
    """Record that someone took data out of the system (an export or a download), and save it right away.

    The row is committed here because these responses stream out after the handler's own work is done; a row
    left pending would be rolled back when the request ends.
    """
    from app.services.audit import write_audit_log

    write_audit_log(
        db,
        action=action,
        target_type="export" if action.startswith("export.") else "document",
        target_id=target_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"institution_id": str(actor.institution_id), **metadata},
    )
    db.commit()


@router.get("/stats")
def get_institution_document_stats(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    from sqlalchemy import case, func

    from app.services.stats_cache import get_institution_stats, set_institution_stats

    institution_id = str(actor.institution_id)
    cached = get_institution_stats(institution_id)
    if cached is not None:
        return success_response(data=cached, request_id=getattr(request.state, "request_id", None))

    # One grouped scan instead of six separate COUNT queries
    row = (
        db.query(
            func.count(Document.id),
            func.sum(case((Document.status == DocumentStatus.active, 1), else_=0)),
            func.sum(case((Document.status == DocumentStatus.revoked, 1), else_=0)),
            func.sum(case((Document.status == DocumentStatus.disputed, 1), else_=0)),
            func.sum(case((Document.status == DocumentStatus.pending_approval, 1), else_=0)),
            func.sum(case((Document.status == DocumentStatus.expired, 1), else_=0)),
        )
        .filter(Document.institution_id == actor.institution_id, Document.deleted_at.is_(None))
        .one()
    )
    data = {
        "total": int(row[0] or 0),
        "active": int(row[1] or 0),
        "revoked": int(row[2] or 0),
        "disputed": int(row[3] or 0),
        "pending_approval": int(row[4] or 0),
        "expired": int(row[5] or 0),
    }
    set_institution_stats(institution_id, data)
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))



def _day_bounds(date_from: str | None, date_to: str | None):
    """Turn two optional YYYY-MM-DD days into [start, end) datetimes. The end day is included."""
    from datetime import date as _date
    from datetime import datetime as _datetime
    from datetime import time as _time
    from datetime import timedelta as _timedelta

    def parse(value: str | None, name: str):
        if not value or not value.strip():
            return None
        try:
            return _date.fromisoformat(value.strip())
        except ValueError:
            raise HTTPException(status_code=400, detail=f"{name} must be a date like 2026-10-31") from None

    start_day, end_day = parse(date_from, "date_from"), parse(date_to, "date_to")
    if start_day and end_day and end_day < start_day:
        raise HTTPException(status_code=400, detail="date_to cannot be before date_from")
    start = _datetime.combine(start_day, _time.min) if start_day else None
    end = _datetime.combine(end_day + _timedelta(days=1), _time.min) if end_day else None
    return start, end


def summarize_verification_outcomes(counts: dict[str, int]) -> dict[str, int]:
    """Cards for the Verifications page. Every outcome is counted somewhere, so the cards add up to the total.

    The older label "VALID" counts as verified. Outcomes without a card of their own (storage trouble, a suspended
    issuer, and so on) are gathered under "other".
    """
    total = sum(counts.values())
    verified = counts.get("VERIFIED", 0) + counts.get("VALID", 0)
    named = {
        "not_found": counts.get("NOT_FOUND", 0),
        "revoked": counts.get("REVOKED", 0),
        "tampered": counts.get("TAMPERED", 0),
        "disputed": counts.get("DISPUTED", 0),
        "expired": counts.get("EXPIRED", 0),
    }
    other = total - verified - sum(named.values())
    return {"total": total, "verified": verified, **named, "other": other}


@router.get("/verifications")
def list_institution_verification_logs(
    request: Request,
    limit: int = 50,
    offset: int = 0,
    outcome: str | None = None,
    search: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    from sqlalchemy import func

    from app.models.logs import VerificationLog
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    # Filtered on the institution recorded with each check: a short index range scan, however large the log is.
    base_query = db.query(VerificationLog).filter(VerificationLog.institution_id == actor.institution_id)

    # Optional filters narrow the list. The summary cards below always show the overall picture.
    from app.services import verification_service as _vs
    known_outcomes = {value for name, value in vars(_vs).items() if name.startswith("OUTCOME_")}
    if outcome and outcome.strip():
        if outcome.strip().upper() not in known_outcomes:
            raise HTTPException(status_code=400, detail="Unknown outcome filter")
        wanted = outcome.strip().upper()
        base_query = base_query.filter(
            VerificationLog.outcome.in_(["VERIFIED", "VALID"]) if wanted == "VERIFIED" else VerificationLog.outcome == wanted
        )
    if search and search.strip():
        base_query = base_query.filter(
            VerificationLog.public_document_id.ilike(like_contains(search), escape=LIKE_ESCAPE)
        )
    start, end = _day_bounds(date_from, date_to)
    if start:
        base_query = base_query.filter(VerificationLog.checked_at >= start)
    if end:
        base_query = base_query.filter(VerificationLog.checked_at < end)

    matching = base_query.count()
    rows = base_query.order_by(VerificationLog.checked_at.desc()).offset(safe_offset).limit(safe_limit).all()
    
    # Single query to fetch outcome counts
    summary_q = (
        db.query(VerificationLog.outcome, func.count(VerificationLog.id))
        .filter(VerificationLog.institution_id == actor.institution_id)
        .group_by(VerificationLog.outcome)
        .all()
    )
    summary = summarize_verification_outcomes(dict(summary_q))

    return success_response(
        data={
            "total": matching,  # rows matching the filters, used for paging
            "limit": safe_limit,
            "offset": safe_offset,
            "summary": summary,
            "items": [
                {
                    "document_id": v.public_document_id,
                    "outcome": v.outcome,
                    "method": v.method,
                    "ip": v.requester_ip,
                    "checked_at": v.checked_at.isoformat(),
                }
                for v in rows
            ],
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/export")
def export_institution_documents_csv(
    request: Request,
    status: str | None = None,
    document_type: str | None = None,
    department: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    file_format: str = Query("csv", alias="format"),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    """Export institution credential issuance records as a sanitized CSV or Excel file."""
    file_format = _check_file_format(file_format)
    from app.models.institution import Institution
    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    inst_code = inst.code if inst else "institution"

    query = db.query(Document).filter(
        Document.institution_id == actor.institution_id,
        Document.deleted_at.is_(None),
    )

    if status:
        try:
            enum_status = DocumentStatus(status)
        except ValueError:
            allowed = ", ".join(item.value for item in DocumentStatus)
            raise HTTPException(status_code=400, detail=f"Invalid status. Must be one of: {allowed}") from None
        query = query.filter(Document.status == enum_status)

    if document_type:
        query = query.filter(Document.document_type == document_type)

    if department:
        query = query.filter(Document.department.ilike(like_contains(department), escape=LIKE_ESCAPE))

    if date_from:
        query = query.filter(Document.created_at >= datetime.combine(date_from, datetime.min.time()))

    if date_to:
        query = query.filter(Document.created_at <= datetime.combine(date_to, datetime.max.time()))

    from sqlalchemy.orm import joinedload

    # One extra row tells us whether the limit cut the export short, so the file never looks complete when it is not.
    rows = (
        query.options(joinedload(Document.student))
        .order_by(Document.created_at.desc())
        .limit(EXPORT_ROW_LIMIT + 1)
        .all()
    )
    truncated = len(rows) > EXPORT_ROW_LIMIT
    rows = rows[:EXPORT_ROW_LIMIT]

    header = [
        "public_document_id", "holder_name", "holder_email", "document_type", "department", "issue_year",
        "grade_class", "status", "evidence_type", "created_at", "expires_at",
    ]
    data_rows = [
        [
            sanitize_csv_cell(d.public_document_id),
            sanitize_csv_cell(d.holder_name),
            sanitize_csv_cell(d.holder_email or (d.student.email if d.student else "")),
            sanitize_csv_cell(d.document_type),
            sanitize_csv_cell(d.department),
            str(d.issue_year),
            sanitize_csv_cell(d.grade_class or ""),
            d.status.value if hasattr(d.status, "value") else str(d.status),
            sanitize_csv_cell(d.evidence_type or ""),
            d.created_at.isoformat() if d.created_at else "",
            d.expires_at.isoformat() if d.expires_at else "",
        ]
        for d in rows
    ]
    base_name = f"dvs_credentials_{inst_code}_{datetime.now(timezone.utc).strftime('%Y%m%d')}"
    _audit_data_access(
        db, actor, "export.documents", inst_code, rows=len(rows), truncated=truncated, format=file_format,
        filters={"status": status, "document_type": document_type, "department": department,
                 "date_from": str(date_from) if date_from else None, "date_to": str(date_to) if date_to else None},
    )
    extra = {"X-Export-Truncated": "true", "X-Export-Row-Limit": str(EXPORT_ROW_LIMIT)} if truncated else None
    return _table_download(file_format, header, data_rows, base_name, "Credentials", extra)


@router.get("/verifications/export")
def export_institution_verifications_csv(
    request: Request,
    outcome: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    file_format: str = Query("csv", alias="format"),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """Export institution verification check logs as a sanitized CSV or Excel file."""
    file_format = _check_file_format(file_format)
    from app.models.institution import Institution
    from app.models.logs import VerificationLog
    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    inst_code = inst.code if inst else "institution"

    query = db.query(VerificationLog).filter(VerificationLog.institution_id == actor.institution_id)

    if outcome:
        query = query.filter(VerificationLog.outcome == outcome)

    if date_from:
        query = query.filter(VerificationLog.checked_at >= datetime.combine(date_from, datetime.min.time()))

    if date_to:
        query = query.filter(VerificationLog.checked_at <= datetime.combine(date_to, datetime.max.time()))

    rows = query.order_by(VerificationLog.checked_at.desc()).limit(10000).all()

    # New columns go at the end, so a spreadsheet or script that reads the older columns by position keeps working.
    header = ["id", "document_id", "outcome", "requester_ip", "checked_at", "method"]
    data_rows = [
        [
            v.id,
            sanitize_csv_cell(v.public_document_id),
            sanitize_csv_cell(v.outcome),
            sanitize_csv_cell(v.requester_ip or ""),
            v.checked_at.isoformat() if v.checked_at else "",
            sanitize_csv_cell(v.method or ""),
        ]
        for v in rows
    ]
    base_name = f"dvs_verifications_{inst_code}_{datetime.now(timezone.utc).strftime('%Y%m%d')}"
    _audit_data_access(db, actor, "export.verifications", inst_code, rows=len(rows), outcome=outcome, format=file_format)
    return _table_download(file_format, header, data_rows, base_name, "Checks")


@router.get("/audit-logs/export")
def export_institution_audit_logs(
    request: Request,
    date_from: str | None = None,
    date_to: str | None = None,
    file_format: str = Query("csv", alias="format"),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    file_format = _check_file_format(file_format)
    from app.models.institution import Institution
    from app.models.logs import AuditLog
    from app.models.user import User as UserModel
    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    inst_code = inst.code if inst else "institution"
    institution_user_ids = select(UserModel.id).where(UserModel.institution_id == actor.institution_id)
    doc_ids = select(Document.public_document_id).where(Document.institution_id == actor.institution_id)
    export_query = db.query(AuditLog).filter(
        or_(
            AuditLog.target_id.in_(doc_ids),
            AuditLog.actor_user_id.in_(institution_user_ids),
        )
    )
    export_start, export_end = _day_bounds(date_from, date_to)
    if export_start:
        export_query = export_query.filter(AuditLog.created_at >= export_start)
    if export_end:
        export_query = export_query.filter(AuditLog.created_at < export_end)
    rows = export_query.order_by(AuditLog.id.asc()).limit(5000).all()
    header = ["Log ID", "Timestamp (UTC)", "Actor Role", "Action Taken", "Target Entity", "Target Identifier", "Audit Chain Hash"]
    data_rows = [
        [
            row.id,
            row.created_at.strftime("%Y-%m-%d %H:%M:%S") if row.created_at else "",
            (row.actor_role or "N/A").replace("_", " ").title(),
            sanitize_csv_cell(row.action),
            (row.target_type or "").replace("_", " ").title(),
            sanitize_csv_cell(row.target_id or ""),
            sanitize_csv_cell(row.chain_hash or ""),
        ]
        for row in rows
    ]
    _audit_data_access(db, actor, "export.audit_logs", inst_code, rows=len(rows), format=file_format)
    return _table_download(file_format, header, data_rows, f"dvs_audit_logs_{inst_code}", "Audit log")


def _report_period(date_from: str | None, date_to: str | None):
    """The [start, end) a report covers: what was asked for, or the last 30 days. At most one year."""
    from datetime import timedelta as _timedelta

    from app.services.report_service import last_days

    start, end = _day_bounds(date_from, date_to)
    if start is None and end is None:
        start, end = last_days(30)
    elif start is None:
        start = end - _timedelta(days=30)
    elif end is None:
        end = datetime.combine(utc_today() + _timedelta(days=1), datetime.min.time())
    if (end - start).days > 366:
        raise HTTPException(status_code=400, detail="Choose a period of one year or less.")
    return start, end


@router.get("/reports/summary")
def institution_report_summary(
    request: Request,
    date_from: str | None = None,
    date_to: str | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    """Issuance and verification numbers for this institution over a period (default: last 30 days)."""
    from app.services.report_service import compute_report_summary

    start, end = _report_period(date_from, date_to)
    return success_response(
        data=compute_report_summary(db, actor.institution_id, start, end),
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/reports/summary/export")
def export_report_summary(
    date_from: str | None = None,
    date_to: str | None = None,
    file_format: str = Query("pdf", alias="format"),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    """The report as a file: PDF to read and print, Excel to work with, CSV to import elsewhere."""
    from app.models.institution import Institution
    from app.services.report_service import compute_report_summary
    from app.services.tabular_export import XLSX_MEDIA_TYPE, summary_to_csv, summary_to_pdf, summary_to_xlsx

    file_format = _check_file_format(file_format, ("pdf", "xlsx", "csv"))
    start, end = _report_period(date_from, date_to)
    institution = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    name, code = (institution.name, institution.code) if institution else ("Institution", "institution")
    summary = compute_report_summary(db, actor.institution_id, start, end)

    if file_format == "pdf":
        content, media_type = summary_to_pdf(summary, name), "application/pdf"
    elif file_format == "xlsx":
        content, media_type = summary_to_xlsx(summary, name), XLSX_MEDIA_TYPE
    else:
        content, media_type = summary_to_csv(summary, name).encode("utf-8-sig"), "text/csv"
    period = summary["period"]
    _audit_data_access(db, actor, "export.report", code, format=file_format, period=f"{period['from']}..{period['to']}")
    filename = f"dvs_report_{code}_{period['from']}_{period['to']}.{file_format}"
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/audit-logs")
def list_institution_audit_logs(
    request: Request,
    limit: int = 50,
    offset: int = 0,
    search: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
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
    if search and search.strip():
        pattern = like_contains(search)
        base_query = base_query.filter(
            or_(AuditLog.action.ilike(pattern, escape=LIKE_ESCAPE), AuditLog.target_id.ilike(pattern, escape=LIKE_ESCAPE))
        )
    start, end = _day_bounds(date_from, date_to)
    if start:
        base_query = base_query.filter(AuditLog.created_at >= start)
    if end:
        base_query = base_query.filter(AuditLog.created_at < end)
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
    student_id: str | None = None,
    cursor: str | None = None,
    limit: int = 50,
    offset: int = 0,
    date_from: str | None = None,
    date_to: str | None = None,
    needs_holder_access: bool = False,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    query = db.query(Document).filter(
        Document.institution_id == actor.institution_id,
        Document.deleted_at.is_(None),
    )
    period_start, period_end = _day_bounds(date_from, date_to)
    if period_start:
        query = query.filter(Document.created_at >= period_start)
    if period_end:
        query = query.filter(Document.created_at < period_end)

    if student_id and student_id.strip():
        from uuid import UUID
        try:
            student_uuid = UUID(student_id.strip())
            query = query.filter(Document.student_id == student_uuid)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid student_id UUID format") from None

    if cursor and cursor.strip():
        from uuid import UUID as _UUID
        try:
            cursor_uuid = _UUID(cursor.strip())
            cursor_doc = db.query(Document).filter(
                Document.id == cursor_uuid,
                Document.institution_id == actor.institution_id,
                Document.deleted_at.is_(None),
            ).first()
            if cursor_doc:
                query = query.filter(
                    (Document.created_at < cursor_doc.created_at) |
                    ((Document.created_at == cursor_doc.created_at) & (Document.id < cursor_doc.id))
                )
        except ValueError:
            pass

    if search and search.strip():
        term = like_contains(search)
        query = query.filter(
            Document.holder_name.ilike(term, escape=LIKE_ESCAPE)
            | Document.department.ilike(term, escape=LIKE_ESCAPE)
            | Document.document_type.ilike(term, escape=LIKE_ESCAPE)
            | Document.public_document_id.ilike(term, escape=LIKE_ESCAPE)
        )

    if status and status.strip():
        from app.models.enums import DocumentStatus
        try:
            status_value = DocumentStatus(status.strip())
        except ValueError as exc:
            allowed = ", ".join(item.value for item in DocumentStatus)
            raise HTTPException(status_code=400, detail=f"Invalid status. Must be one of: {allowed}") from exc
        query = query.filter(Document.status == status_value)
    if needs_holder_access:
        query = query.filter(holder_access.without_access())

    total = query.count()
    rows = query.order_by(Document.created_at.desc(), Document.id.desc()).offset(safe_offset).limit(safe_limit).all()
    # One query for the whole page, not one per row.
    locked_out = {
        doc_id
        for (doc_id,) in db.query(Document.id).filter(
            Document.id.in_([row.id for row in rows]), Document.deleted_at.is_(None), holder_access.without_access()
        )
    }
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
            "needs_holder_access": row.id in locked_out,
            "created_at": row.created_at.isoformat(),
            "stamped_pdf_key": getattr(row, "stamped_pdf_key", None),
            "has_source_file": bool(row.file_object_key),
            "revoke_requested": getattr(row, "revoke_requested_at", None) is not None,
            "created_by_me": getattr(row, "created_by", None) == actor.id,
        }
        for row in rows
    ]
    next_cursor = data[-1]["id"] if len(data) == safe_limit else None
    return success_response(
        data={"total": total, "limit": safe_limit, "offset": safe_offset, "next_cursor": next_cursor, "items": data},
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
    qr_position: str | None = Form(default=None),
    create_pin: bool = Form(default=False),
    source_file: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    import json as _json
    normalized_document_type = document_type.strip().upper()
    if normalized_document_type not in ALLOWED_DOCUMENT_TYPES:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid document type. Allowed values: {', '.join(sorted(ALLOWED_DOCUMENT_TYPES))}",
        )

    current_year = local_today().year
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
            parsed_expires_at = datetime.fromisoformat(expires_at.strip().replace("Z", "+00:00"))
            if parsed_expires_at.tzinfo:  # stored as UTC, so a time given for another timezone is converted first
                parsed_expires_at = parsed_expires_at.astimezone(timezone.utc).replace(tzinfo=None)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid expiry date format") from None
        if parsed_expires_at.date() < date(issue_year, 1, 1):
            raise HTTPException(status_code=400, detail="Expiry date cannot be before the issue year")

    from uuid import UUID as _UUID
    parsed_student_id = None
    if student_id and student_id.strip():
        try:
            parsed_student_id = _UUID(student_id.strip())
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid student ID format") from None

    parsed_metadata: dict = {}
    if document_metadata and document_metadata.strip():
        try:
            parsed_metadata = _json.loads(document_metadata)
            if not isinstance(parsed_metadata, dict):
                raise ValueError
        except (ValueError, _json.JSONDecodeError):
            raise HTTPException(status_code=400, detail="document_metadata must be a valid JSON object") from None

    if qr_position and qr_position.strip():
        parsed_metadata["qr_position"] = qr_position.strip().lower()

    # Use institution default_evidence_type if caller did not supply one
    resolved_evidence_type = (
        evidence_type.strip()
        if evidence_type and evidence_type.strip()
        else getattr(actor.institution, "default_evidence_type", "full_transcript") or "full_transcript"
    )

    pin = holder_access.new_pin() if create_pin else None
    row = create_document_record(
        db=db,
        actor=actor,
        holder_name=holder_name,
        document_type=normalized_document_type,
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
        verification_pin_hash=holder_access.hash_pin(pin) if pin else None,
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
            "has_source_file": bool(row.file_object_key),
            "qr_public_url": f"/api/v1/verification/{quote(row.public_document_id, safe='')}/qr" if row.status.value == "active" else None,
            "stamped_pdf_url": stamped_asset_url(row.stamped_pdf_key) if getattr(row, "stamped_pdf_key", None) else None,
            # Shown this once: only its hash is kept.
            "verification_pin": pin,
            "created_at": row.created_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/bulk/template")
def download_csv_template():
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "holder_name",
        "document_type",
        "department",
        "issue_year",
        "grade_class",
        "evidence_type",
        "custom_id",
        "holder_email",
        "student_number",
        "pdf_filename",
    ])
    writer.writerow([
        "Jean Pierre Habimana",
        "DEG",
        "Computer Science",
        "2026",
        "First Class Honors",
        "full_transcript",
        "",
        "jean@example.com",
        "22001234",
        "jean_degree.pdf",
    ])
    writer.writerow([
        "Marie Claire Uwase",
        "TRN",
        "Data Science",
        "2026",
        "",
        "training_record",
        "",
        "marie@example.com",
        "22001235",
        "marie_training.pdf",
    ])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=dvs_bulk_template.csv"},
    )


@router.get("/allowance")
def document_allowance_endpoint(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """How many more documents this institution may issue now.

    A document counts when it is issued or approved, on a paid plan and on the free trial alike. A registrar's
    submissions wait for approval and do not use it up, so the limit is reported as not applying to a registrar."""
    from app.services.billing_service import document_allowance

    if actor.institution_id is None:
        raise HTTPException(status_code=400, detail="An institution is required.")
    allowance = document_allowance(db, actor.institution_id)
    db.commit()
    applies = actor.role == UserRole.institution_admin
    data = {"applies": True, **allowance} if applies else {
        "applies": False, "kind": "none", "limit": None, "used": 0, "remaining": None, "blocked": False,
    }
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/revoke-requests")
def list_revoke_requests(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    """Open revocation requests from registrars, oldest first, for the admin's approval queue."""
    rows = (
        db.query(Document, User.email)
        .outerjoin(User, User.id == Document.revoke_requested_by)
        .filter(
            Document.institution_id == actor.institution_id,
            Document.deleted_at.is_(None),
            Document.revoke_requested_at.is_not(None),
        )
        .order_by(Document.revoke_requested_at.asc())
        .limit(200)
        .all()
    )
    items = [
        {
            "public_document_id": doc.public_document_id,
            "holder_name": doc.holder_name,
            "document_type": doc.document_type,
            "department": doc.department,
            "issue_year": doc.issue_year,
            "status": doc.status.value,
            "reason": doc.revoke_request_reason,
            "requested_at": doc.revoke_requested_at.isoformat(),
            "requested_by_email": requester_email,
        }
        for doc, requester_email in rows
    ]
    return success_response(
        data={"total": len(items), "items": items},
        request_id=getattr(request.state, "request_id", None),
    )


class IntegrityCheckRequest(BaseModel):
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=100, ge=1, le=200)


@router.post("/integrity-check")
def integrity_check_endpoint(
    body: IntegrityCheckRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    """Re-check a page of this institution's issued documents against their signatures and stored files.

    Read-only: it reports what looks wrong (a changed file, a record that no longer matches its signature, a blank
    original) and leaves the decision, such as revoking, to a person."""
    from app.services.integrity_service import run_integrity_check

    if actor.institution_id is None:
        raise HTTPException(status_code=400, detail="An institution is required.")
    return success_response(
        data=run_integrity_check(db, actor, offset=body.offset, limit=body.limit),
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/bulk")
def bulk_register_documents(
    request: Request,
    csv_file: UploadFile = File(...),
    pdf_zip: UploadFile = File(..., description="ZIP archive of PDFs named to match csv pdf_filename"),
    terms_agreed: str = Form(default="false"),
    dry_run: str = Form(default="false"),
    create_missing_students: str = Form(default="false"),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    request_id = getattr(request.state, "request_id", None)
    csv_bytes = csv_file.file.read(MAX_BULK_CSV_BYTES + 1)
    if len(csv_bytes) > MAX_BULK_CSV_BYTES:
        raise HTTPException(status_code=413, detail="CSV file exceeds the maximum size of 2 MB.")
    try:
        csv_text = csv_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="CSV file must use valid UTF-8 encoding.") from exc

    zip_bytes = pdf_zip.file.read(MAX_ZIP_BYTES + 1)
    if len(zip_bytes) > MAX_ZIP_BYTES:
        raise HTTPException(status_code=413, detail="ZIP file exceeds the maximum size of 100 MB.")

    if not zip_bytes:
        raise HTTPException(
            status_code=400,
            detail="A ZIP file of PDFs is required. Each CSV row must reference a pdf_filename inside the ZIP.",
        )

    pdfs = load_pdfs_from_zip(zip_bytes)
    parsed_rows, failed = parse_bulk_csv(csv_text, terms_agreed=terms_agreed.lower() == "true")
    if parsed_rows and len(parsed_rows) > MAX_BULK_ROWS:
        raise HTTPException(
            status_code=413,
            detail=f"Bulk import exceeds the maximum of {MAX_BULK_ROWS} rows per file.",
        )

    # Early exit when CSV itself is invalid
    if not parsed_rows and failed and failed[0].get("row") == 0:
        from app.services.bulk_document_service import bulk_result
        return success_response(
            data=bulk_result(len(failed), [], failed),
            request_id=request_id,
        )

    data = register_bulk_documents(
        db=db,
        actor=actor,
        parsed_rows=parsed_rows,
        failed=failed,
        pdfs=pdfs,
        dry_run=dry_run.lower() == "true",
        create_missing_students=create_missing_students.lower() == "true",
    )
    return success_response(data=data, request_id=request_id)


class CertificateAssignment(BaseModel):
    filename: str
    student_number: str
    document_type: str
    qr_position: str | None = None
    shared: bool = False
    expires_at: str | None = None
    create_pin: bool = False  # for somebody without an email: the PIN is returned once


@router.post("/bulk/stamp-preview")
def preview_stamp_on_certificate(
    pdf_file: UploadFile = File(...),
    position: str = Form(default="bottom_right"),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """One uploaded certificate with a clearly marked SIMULATION of the QR stamp. Nothing is saved."""
    from fastapi.responses import Response as _Response

    from app.services import upload_validation
    from app.services.image_pdf import ensure_pdf_bytes
    from app.services.pdf_embed import POSITIONS, normalize_position, render_stamp_preview
    from app.services.qr import generate_qr_bytes

    chosen = normalize_position(position)
    if chosen is None:
        raise HTTPException(
            status_code=400,
            detail="Choose a corner (" + ", ".join(POSITIONS) + ") or a custom place such as custom:0.5,0.5.",
        )
    data = pdf_file.file.read(upload_validation.MAX_PDF_BYTES + 1)
    if len(data) > upload_validation.MAX_PDF_BYTES:
        raise HTTPException(status_code=413, detail="This PDF is too large to preview.")
    data = ensure_pdf_bytes(data)
    upload_validation.validate_pdf_content(data)
    try:
        preview = render_stamp_preview(data, generate_qr_bytes("PREVIEW"), chosen)
    except Exception as exc:
        raise HTTPException(status_code=422, detail="This file could not be previewed.") from exc
    return _Response(
        content=preview,
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="stamp-preview.pdf"', "Cache-Control": "no-store"},
    )


@router.post("/bulk/match")
def match_certificate_batch(
    request: Request,
    pdf_zip: UploadFile | None = File(None),
    pdf_files: list[UploadFile] | None = File(None),
    student_ids: str = Form(default=""),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """Read certificate text and suggest a registered student. Nothing is saved."""
    if actor.institution_id is None:
        raise HTTPException(status_code=400, detail="An institution is required.")
    selected_student_ids = []
    for raw_id in (student_ids or "").split(","):
        raw_id = raw_id.strip()
        if not raw_id:
            continue
        try:
            selected_student_ids.append(UUID(raw_id))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="A selected student is not valid.") from exc
    if len(selected_student_ids) > 1000:
        raise HTTPException(status_code=413, detail="Select no more than 1,000 students at a time.")
    if len(set(selected_student_ids)) != len(selected_student_ids):
        raise HTTPException(status_code=400, detail="A student was selected more than once.")
    pdfs = collect_certificate_pdfs(pdf_zip, pdf_files)
    people = (
        load_people(db, actor.institution_id, selected_student_ids)
        if selected_student_ids
        else load_people(db, actor.institution_id)
    )
    # Files this institution has already registered, found by their fingerprint, so the person is told now and
    # not after pressing Generate. This follows the same rule as registration (a deleted record still counts).
    import hashlib

    digests = {hashlib.sha256(content).hexdigest() for content in pdfs.values()}
    registered = {}
    if digests:
        for public_id, original, stamped in db.query(  # a rejected (deleted) record frees its file, as at registration
            Document.public_document_id, Document.file_sha256, Document.stamped_file_sha256
        ).filter(
            Document.institution_id == actor.institution_id,
            Document.deleted_at.is_(None),
            or_(Document.file_sha256.in_(digests), Document.stamped_file_sha256.in_(digests)),
        ):
            for digest in (original, stamped):
                if digest in digests:
                    registered.setdefault(digest, public_id)
    proposals = propose_matches(pdfs, people, registered)
    return success_response(
        data={
            "proposals": proposals,
            "students": [
                {
                    "id": person.id,
                    "student_number": person.student_number,
                    "full_name": person.full_name,
                    "email": person.email,
                    "department": person.department,
                }
                for person in people
            ],
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/bulk/register-matched")
def register_matched_certificates(
    request: Request,
    assignments: str = Form(...),
    terms_agreed: str = Form(default="false"),
    pdf_zip: UploadFile | None = File(None),
    pdf_files: list[UploadFile] | None = File(None),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """Register certificates a person has already paired. Students are never created."""
    if terms_agreed.lower() != "true":
        raise HTTPException(
            status_code=400,
            detail="You must confirm that these records are authorized before registering them.",
        )
    if actor.institution_id is None:
        raise HTTPException(status_code=400, detail="An institution is required.")
    try:
        raw_assignments = json.loads(assignments)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="The certificate choices were not valid.") from exc
    if not isinstance(raw_assignments, list) or not raw_assignments:
        raise HTTPException(status_code=400, detail="Choose at least one certificate to register.")
    if len(raw_assignments) > MAX_BULK_ROWS:
        raise HTTPException(status_code=413, detail="Bulk import exceeds the maximum of 200 PDFs.")
    try:
        choices = [CertificateAssignment.model_validate(item).model_dump() for item in raw_assignments]
    except ValidationError as exc:
        raise HTTPException(
            status_code=400,
            detail="Each certificate needs a file name, a student ID, and a document type.",
        ) from exc

    pdfs = collect_certificate_pdfs(pdf_zip, pdf_files)
    people = load_people(db, actor.institution_id)
    parsed_rows, failed = rows_from_assignments(choices, pdfs, people)
    if parsed_rows and actor.institution is not None:
        # Refuse the whole batch up front, with exact numbers, instead of issuing part of it.
        # A document counts when it is issued (an administrator's batch) or approved (a registrar's submission),
        # on a paid plan and on the free trial alike. So only an administrator's batch is checked here; a
        # registrar's submissions are checked one by one when they are approved.
        from app.services.billing_service import assert_batch_fits_plan
        from app.services.trial_service import check_batch_fits

        if actor.role == UserRole.institution_admin:
            check_batch_fits(actor.institution, len(parsed_rows))
            assert_batch_fits_plan(db, actor.institution_id, len(parsed_rows))
    if not parsed_rows:
        return success_response(
            data=bulk_result(len(failed), [], failed),
            request_id=getattr(request.state, "request_id", None),
        )
    data = register_bulk_documents(
        db=db,
        actor=actor,
        parsed_rows=parsed_rows,
        failed=failed,
        pdfs=pdfs,
        dry_run=False,
        create_missing_students=False,
    )
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


class BulkApproveRequest(BaseModel):
    public_document_ids: list[str]


@router.post("/approve-bulk")
def approve_documents_bulk_endpoint(
    body: BulkApproveRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    """Approve pending documents. More than 50 ids is rejected instead of dropped."""
    data = approve_documents_bulk(db=db, actor=actor, public_document_ids=body.public_document_ids)
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/{public_document_id:path}/history")
def document_history(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    """One document's details, what happened to it, and how often it was checked."""
    if not re.match(r"^[A-Za-z0-9\-_/]+$", public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.institution_id == actor.institution_id,
        Document.deleted_at.is_(None),
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    from app.services.document_history import build_document_history

    return success_response(
        data=build_document_history(db, row),
        request_id=getattr(request.state, "request_id", None),
    )


def _own_document_or_404(db: Session, actor: User, public_document_id: str) -> Document:
    if not re.match(r"^[A-Za-z0-9\-_/]+$", public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.institution_id == actor.institution_id,
        Document.deleted_at.is_(None),
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    return row


def _qr_png_response(row: Document, *, attachment: bool):
    """The QR image for a document, drawn fresh from its permanent verification address."""
    from fastapi.responses import Response as _Response

    from app.services.qr import generate_qr_bytes

    verify_url = f"{settings.VERIFY_BASE_URL}/{quote(row.public_document_id, safe='')}"
    disposition = "attachment" if attachment else "inline"
    safe_name = re.sub(r"[^A-Za-z0-9\-_]", "_", row.public_document_id)
    return _Response(
        content=generate_qr_bytes(verify_url),
        media_type="image/png",
        headers={"Content-Disposition": f'{disposition}; filename="{safe_name}_qr.png"', "Cache-Control": "private, no-store"},
    )


@router.get("/{public_document_id:path}/qr")
def document_qr_image(
    public_document_id: str,
    download: bool = False,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    """The document's QR code as a PNG (shown on the document screen, or saved with ?download=true)."""
    row = _own_document_or_404(db, actor, public_document_id)
    if download:
        _audit_data_access(db, actor, "document.qr_downloaded", row.public_document_id)
    return _qr_png_response(row, attachment=download)


@router.post("/{public_document_id:path}/qr/regenerate")
def regenerate_document_qr(
    public_document_id: str,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """Draw a fresh QR image (for example after the public address changed) and record that it was done.

    The signed PDF is not touched: the QR already printed on it points at this document's permanent page,
    so it keeps working. Only the standalone image is re-created.
    """
    row = _own_document_or_404(db, actor, public_document_id)
    _audit_data_access(db, actor, "document.qr_regenerated", row.public_document_id)
    return _qr_png_response(row, attachment=True)


@router.get("/{public_document_id:path}/download")
def download_stamped_pdf(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    if not re.match(r"^[A-Za-z0-9\-_/]+$", public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.institution_id == actor.institution_id,
        Document.deleted_at.is_(None),
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    from app.services.artifact_access import check_pdf_access
    pdf_bytes = check_pdf_access(db, public_document_id, staff_institution_id=actor.institution_id)
    from fastapi.responses import Response as _Response
    _audit_data_access(db, actor, "document.pdf_downloaded", public_document_id)
    return _Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{public_document_id}_verified.pdf"'},
    )


class BulkDownloadStampedZipRequest(BaseModel):
    public_document_ids: list[str]


def _selected_documents(db: Session, actor: User, public_ids: list[str]) -> tuple[list[Document], list[str]]:
    if not public_ids:
        raise HTTPException(status_code=400, detail="No document IDs provided.")
    wanted = list(dict.fromkeys(public_ids))  # same order, no repeats
    if len(wanted) > 200:
        raise HTTPException(status_code=413, detail="Exceeds maximum limit of 200 documents.")
    docs = (
        db.query(Document)
        .filter(
            Document.public_document_id.in_(wanted),
            Document.institution_id == actor.institution_id,
            Document.deleted_at.is_(None),
        )
        .all()
    )
    if not docs:
        raise HTTPException(status_code=404, detail="No document records found.")
    return docs, wanted


@router.post("/bulk/download-stamped-zip")
def download_stamped_documents_zip(
    body: BulkDownloadStampedZipRequest,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """The chosen documents as a ZIP. Anything that cannot be included is listed inside it."""
    from app.services.bulk_download import (
        build_zip_file,
        collect_stamped_pdfs,
        response_headers,
        stream_file,
    )

    docs, wanted = _selected_documents(db, actor, body.public_document_ids)
    collected = collect_stamped_pdfs(db, docs, actor.institution_id, wanted_ids=wanted)
    _audit_data_access(db, actor, "document.bulk_download_zip", None, documents=len(docs))
    archive, size = build_zip_file(collected)
    headers = response_headers(collected, f"stamped_documents_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.zip")
    headers["Content-Length"] = str(size)
    return StreamingResponse(stream_file(archive), media_type="application/zip", headers=headers)


@router.post("/bulk/download-print-pdf")
def download_print_pdf(
    body: BulkDownloadStampedZipRequest,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """The chosen documents in ONE PDF, sorted by holder name, ready to print."""
    from app.services.bulk_download import (
        build_print_pdf,
        print_file_name,
        collect_stamped_pdfs,
        response_headers,
    )

    docs, wanted = _selected_documents(db, actor, body.public_document_ids)
    collected = collect_stamped_pdfs(db, docs, actor.institution_id, wanted_ids=wanted)
    _audit_data_access(db, actor, "document.bulk_download_print", None, documents=len(docs))
    return Response(
        content=build_print_pdf(collected),
        media_type="application/pdf",
        headers=response_headers(collected, print_file_name(collected, f"to_print_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.pdf")),
    )


class _HolderAccessBody(BaseModel):
    holder_email: EmailStr | None = None
    create_pin: bool = False


@router.post("/{public_document_id:path}/holder-access")
def add_document_holder_access(
    public_document_id: str,
    body: _HolderAccessBody,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """Give an older document an email or a PIN, so its holder can open the details the public no longer sees."""
    row = _own_document_or_404(db, actor, public_document_id)
    email = _normalize_optional_email(body.holder_email, "holder_email")
    pin = holder_access.add_holder_access(db, actor, row, holder_email=email, create_pin=body.create_pin)
    return success_response(
        data={
            "public_document_id": row.public_document_id,
            "access": holder_access.access_summary(row),
            "verification_pin": pin,
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/{public_document_id:path}/source-file", response_model=ApiResponse[DocumentOut])
def attach_document_source_file(
    public_document_id: str,
    request: Request,
    source_file: UploadFile = File(...),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    if source_file.size and source_file.size > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="PDF file is too large. Maximum allowed size is 20 MB.")

    row = attach_source_pdf_to_pending_document(
        db=db,
        actor=actor,
        public_document_id=public_document_id,
        source_file=source_file,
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
            "has_source_file": bool(row.file_object_key),
            "qr_public_url": None,
            "stamped_pdf_url": None,
            "created_at": row.created_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/{public_document_id:path}/revoke", response_model=ApiResponse[StatusResponse])
def revoke_document(
    public_document_id: str,
    request: Request,
    reason: str = Form(default=""),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    from app.services.user_access import get_effective_role

    if get_effective_role(db, actor) == UserRole.registrar:
        # A registrar cannot withdraw a live credential alone; the request waits for an admin.
        row = request_revoke_document_record(db=db, actor=actor, public_document_id=public_document_id, reason=reason)
        return success_response(
            data={"status": "revoke_requested", "public_document_id": row.public_document_id},
            request_id=getattr(request.state, "request_id", None),
        )
    row = revoke_document_record(db=db, actor=actor, public_document_id=public_document_id, reason=reason)
    return success_response(
        data={"status": row.status.value, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/{public_document_id:path}/reject", response_model=ApiResponse[StatusResponse])
def reject_pending_document(
    public_document_id: str,
    request: Request,
    reason: str = Form(default=""),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """Reject a submission waiting for approval (admin) or withdraw your own (registrar)."""
    row, outcome = reject_pending_document_record(
        db=db, actor=actor, public_document_id=public_document_id, reason=reason,
    )
    return success_response(
        data={"status": outcome, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


class DisputeDecisionBody(BaseModel):
    decision: str = Field(pattern="^(reinstate|uphold)$")
    note: str | None = Field(default=None, max_length=500)


@router.post("/{public_document_id:path}/dispute-decision", response_model=ApiResponse[StatusResponse])
def decide_dispute(
    public_document_id: str,
    body: DisputeDecisionBody,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """The institution decides a holder's dispute: reinstate the document, or uphold the revocation."""
    row = decide_dispute_record(
        db=db, actor=actor, public_document_id=public_document_id, uphold=body.decision == "uphold", note=body.note,
    )
    return success_response(
        data={"status": row.status.value, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


class RevokeDecisionBody(BaseModel):
    decision: str = Field(pattern="^(approve|decline)$")
    note: str | None = Field(default=None, max_length=500)


@router.post("/{public_document_id:path}/revoke-decision", response_model=ApiResponse[StatusResponse])
def decide_revoke_request(
    public_document_id: str,
    body: RevokeDecisionBody,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    """Approve (revokes the credential) or decline (it stays valid) a registrar's revocation request."""
    row = decide_revoke_request_record(
        db=db,
        actor=actor,
        public_document_id=public_document_id,
        approve=body.decision == "approve",
        note=body.note,
    )
    return success_response(
        data={"status": row.status.value, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/{public_document_id:path}/reissue")
def reissue_document(
    public_document_id: str,
    request: Request,
    reason: str = Form(...),
    holder_name: str | None = Form(default=None),
    department: str | None = Form(default=None),
    grade_class: str | None = Form(default=None),
    issue_year: int | None = Form(default=None),
    document_type: str | None = Form(default=None),
    custom_document_id: str | None = Form(default=None),
    file: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    new_doc = reissue_document_record(
        db=db,
        actor=actor,
        original_public_document_id=public_document_id,
        reason=reason,
        holder_name=holder_name,
        department=department,
        grade_class=grade_class,
        issue_year=issue_year,
        document_type=document_type,
        source_file=file,
        custom_document_id=custom_document_id,
    )
    return success_response(
        data={
            "status": new_doc.status.value,
            "public_document_id": new_doc.public_document_id,
            "superseded_document_id": public_document_id,
            "holder_name": new_doc.holder_name,
            "document_type": new_doc.document_type,
        },
        request_id=getattr(request.state, "request_id", None),
    )


class _DisputeBody(BaseModel):
    contact_email: EmailStr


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
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.deleted_at.is_(None),
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")

    from app.services.otp_service import validate_proof_access_token
    proof_token = request.cookies.get(PROOF_ACCESS_COOKIE)
    if not validate_proof_access_token(public_document_id, proof_token):
        raise HTTPException(
            status_code=403,
            detail="Disputing this document requires a valid verification code.",
        )

    row = dispute_document_record(db=db, public_document_id=public_document_id, contact_email=body.contact_email)
    return success_response(
        data={"status": row.status.value, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


from fastapi import BackgroundTasks


@router.post("/{public_document_id:path}/approve", response_model=ApiResponse[DocumentOut])
def approve_document(
    public_document_id: str,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    from urllib.parse import quote
    row = approve_document_record(
        db=db, 
        actor=actor, 
        public_document_id=public_document_id,
        background_tasks=background_tasks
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
            "has_source_file": bool(row.file_object_key),
            "qr_public_url": f"/api/v1/verification/{quote(row.public_document_id, safe='')}/qr",
            "stamped_pdf_url": stamped_asset_url(row.stamped_pdf_key) if getattr(row, "stamped_pdf_key", None) else None,
            "created_at": row.created_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )


class LinkStudentRequest(BaseModel):
    student_id: str | None = None


@router.patch("/{public_document_id:path}/student", response_model=ApiResponse[DocumentOut])
def link_document_to_student(
    public_document_id: str,
    body: LinkStudentRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    from uuid import UUID

    from app.models.student import Student
    from app.services.audit import write_audit_log

    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.institution_id == actor.institution_id,
        Document.deleted_at.is_(None),
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")


    if row.status != DocumentStatus.pending_approval:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot mutate student links on a {row.status.value} document. Only pending_approval documents may be linked or unlinked. For issued documents, follow the audited correction and reissue flow.",
        )

    if body.student_id and body.student_id.strip():
        try:
            student_uuid = UUID(body.student_id.strip())
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid student ID format") from None
        student = db.query(Student).filter_by(id=student_uuid, institution_id=actor.institution_id).first()
        if not student:
            raise HTTPException(status_code=404, detail="Student not found in your institution")
        row.student_id = student.id
        if student.full_name:
            row.holder_name = student.full_name
        write_audit_log(
            db,
            action="document.link_student",
            target_type="document",
            target_id=str(row.id),
            actor_user_id=actor.id,
            actor_role=actor.role.value if hasattr(actor.role, "value") else str(actor.role),
            metadata={"public_id": public_document_id, "student_id": str(student.id)},
        )
    else:
        row.student_id = None
        write_audit_log(
            db,
            action="document.unlink_student",
            target_type="document",
            target_id=str(row.id),
            actor_user_id=actor.id,
            actor_role=actor.role.value if hasattr(actor.role, "value") else str(actor.role),
            metadata={"public_id": public_document_id},
        )

    db.commit()
    db.refresh(row)

    from urllib.parse import quote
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
            "student_id": str(row.student_id) if row.student_id else None,
            "qr_code_path": row.qr_code_path,
            "has_source_file": bool(row.file_object_key),
            "qr_public_url": f"/api/v1/verification/{quote(row.public_document_id, safe='')}/qr",
            "stamped_pdf_url": stamped_asset_url(row.stamped_pdf_key) if getattr(row, "stamped_pdf_key", None) else None,
            "created_at": row.created_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )
