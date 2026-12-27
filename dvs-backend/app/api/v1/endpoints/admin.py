import csv
import io
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

import os

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.database import get_db
from app.core.responses import success_response
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution as InstitutionModel
from app.models.logs import AuditLog, VerificationLog
from app.models.student import Student
from app.models.user import User
from app.schemas.common import ApiResponse, StatusResponse
from app.schemas.institution import InstitutionAdminOut, InstitutionUserOut
from app.services.admin_service import (
    approve_institution as approve_institution_service,
)
from app.services.admin_service import (
    archive_institution as archive_institution_service,
)
from app.services.admin_service import (
    create_institution_user as create_institution_user_service,
)
from app.services.admin_service import (
    delete_institution as delete_institution_service,
)
from app.services.admin_service import (
    list_approved_institutions as list_approved_institutions_service,
)
from app.services.admin_service import (
    list_archived_institutions as list_archived_institutions_service,
)
from app.services.admin_service import (
    list_pending_institutions as list_pending_institutions_service,
)
from app.services.admin_service import (
    list_suspended_institutions as list_suspended_institutions_service,
)
from app.services.admin_service import (
    reactivate_institution as reactivate_institution_service,
)
from app.services.admin_service import (
    reject_institution as reject_institution_service,
)
from app.services.admin_service import (
    restore_institution as restore_institution_service,
)
from app.services.admin_service import (
    revoke_institution_key as revoke_institution_key_service,
)
from app.services.admin_service import (
    rotate_institution_key as rotate_institution_key_service,
)
from app.services.admin_service import (
    suspend_institution as suspend_institution_service,
)
from app.services.audit import verify_audit_chain as _verify_audit_chain_service
from app.services.audit import write_audit_log
from app.services.billing_service import (
    admin_assign_plan,
    admin_update_plan,
    get_admin_finance_summary,
    list_admin_billing,
    record_manual_institution_payment,
)
from app.services.bulk_document_service import sanitize_csv_cell
from app.services.document_service import decide_dispute_record
from app.services.search_text import LIKE_ESCAPE, like_contains
from app.services.stats_cache import invalidate_admin_stats
from app.services.support_service import (
    list_admin_support_messages,
    mark_support_message_read,
    reply_to_support_message,
)
from app.services.verification_service import OUTCOME_NOT_FOUND, OUTCOME_VERIFIED

router = APIRouter()


def _today_start_utc() -> datetime:
    now = datetime.now(timezone.utc)
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


class CreateInstitutionUserRequest(BaseModel):
    institution_id: UUID
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    role: Literal["institution_admin", "registrar", "auditor"]


# ── Audit logs ────────────────────────────────────────────────────────────────

@router.get("/audit-logs/verify-chain")
def verify_audit_chain_endpoint(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """T07 — Re-compute and verify the complete audit log chain integrity."""
    result = _verify_audit_chain_service(db)
    return success_response(
        data=result,
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/audit-logs/export")
def export_audit_logs(
    action: str | None = None,
    actor_role: str | None = None,
    target_type: str | None = None,
    target_id: str | None = None,
    institution_id: UUID | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    sort_order: str = "asc",
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    query = db.query(AuditLog)

    if action:
        query = query.filter(AuditLog.action == action)
    if actor_role:
        query = query.filter(AuditLog.actor_role == actor_role)
    if target_type:
        query = query.filter(AuditLog.target_type == target_type)
    if target_id:
        query = query.filter(AuditLog.target_id.ilike(like_contains(target_id), escape=LIKE_ESCAPE))
    if institution_id:
        inst_user_ids = select(User.id).where(User.institution_id == institution_id)
        inst_doc_ids = select(Document.public_document_id).where(Document.institution_id == institution_id)
        query = query.filter(
            or_(
                AuditLog.target_id == str(institution_id),
                AuditLog.target_id.in_(inst_doc_ids),
                AuditLog.actor_user_id.in_(inst_user_ids),
            )
        )
    if date_from:
        query = query.filter(AuditLog.created_at >= datetime.combine(date_from, datetime.min.time()))
    if date_to:
        query = query.filter(AuditLog.created_at <= datetime.combine(date_to, datetime.max.time()))

    if str(sort_order).lower() == "desc":
        rows = query.order_by(AuditLog.id.desc()).limit(10000).all()
    else:
        # Default ascending order: Log #1 starts at the top of the spreadsheet
        rows = query.order_by(AuditLog.id.asc()).limit(10000).all()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Log ID",
        "Timestamp (UTC)",
        "Actor User ID",
        "Actor Role",
        "Action Taken",
        "Target Entity",
        "Target Identifier",
        "Event Metadata",
        "Audit Chain Hash",
    ])
    for row in rows:
        writer.writerow([
            row.id,
            row.created_at.strftime("%Y-%m-%d %H:%M:%S") if row.created_at else "",
            str(row.actor_user_id) if row.actor_user_id else "System / Public",
            (row.actor_role or "N/A").replace("_", " ").title(),
            sanitize_csv_cell(row.action),
            (row.target_type or "").replace("_", " ").title(),
            sanitize_csv_cell(row.target_id or ""),
            sanitize_csv_cell(row.metadata_json or "{}"),
            sanitize_csv_cell(row.chain_hash or ""),
        ])
    output.seek(0)
    filename = f"ddvs_audit_logs_{datetime.now(timezone.utc).strftime('%Y%m%d')}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/audit-logs/actions")
def list_audit_actions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Distinct audit action names across the whole log (feeds the audit action filter)."""
    rows = db.query(AuditLog.action).distinct().order_by(AuditLog.action.asc()).all()
    return success_response(
        data=[r[0] for r in rows if r[0]],
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/audit-logs")
def list_audit_logs(
    request: Request,
    action: str | None = None,
    actor_role: str | None = None,
    target_type: str | None = None,
    target_id: str | None = None,
    institution_id: UUID | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)

    query = db.query(AuditLog)
    if action:
        query = query.filter(AuditLog.action == action)
    if actor_role:
        query = query.filter(AuditLog.actor_role == actor_role)
    if target_type:
        query = query.filter(AuditLog.target_type == target_type)
    if target_id:
        query = query.filter(AuditLog.target_id.ilike(like_contains(target_id), escape=LIKE_ESCAPE))
    if institution_id:
        inst_user_ids = select(User.id).where(User.institution_id == institution_id)
        inst_doc_ids = select(Document.public_document_id).where(Document.institution_id == institution_id)
        query = query.filter(
            or_(
                AuditLog.target_id == str(institution_id),
                AuditLog.target_id.in_(inst_doc_ids),
                AuditLog.actor_user_id.in_(inst_user_ids),
            )
        )
    if date_from:
        query = query.filter(AuditLog.created_at >= datetime.combine(date_from, datetime.min.time()))
    if date_to:
        query = query.filter(AuditLog.created_at <= datetime.combine(date_to, datetime.max.time()))

    total = query.count()
    rows = (
        query
        .order_by(AuditLog.created_at.desc())
        .offset(safe_offset)
        .limit(safe_limit)
        .all()
    )
    return success_response(
        data={
            "total": total,
            "limit": safe_limit,
            "offset": safe_offset,
            "items": [
                {
                    "id": row.id,
                    "actor_user_id": str(row.actor_user_id) if row.actor_user_id else None,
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


# ── Stats ─────────────────────────────────────────────────────────────────────

def _report_scope(db: Session, start, end, institution: str | None) -> tuple[dict, str]:
    """The platform report, or (``institution`` given, by code) the same report for that one institution.

    One institution's figures come from the very function its own reports screen uses, so the two always agree.
    """
    from app.services.report_service import compute_platform_report_summary, compute_report_summary

    code = (institution or "").strip()
    if not code:
        return compute_platform_report_summary(db, start, end), "All institutions"
    inst = db.query(InstitutionModel).filter(func.lower(InstitutionModel.code) == code.lower()).first()
    if not inst:
        raise HTTPException(status_code=404, detail="No institution has this code.")
    summary = compute_report_summary(db, inst.id, start, end)
    summary["institution"] = {
        "name": inst.name,
        "code": inst.code,
        "status": inst.status.value if hasattr(inst.status, "value") else str(inst.status),
    }
    return summary, inst.name


@router.get("/reports/summary")
def platform_report_summary(
    request: Request,
    date_from: str | None = None,
    date_to: str | None = None,
    institution: str | None = Query(default=None, max_length=50),
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Issuance and verification numbers over a period (default: last 30 days), across every institution or, with
    ``institution`` (its code), for that one."""
    from app.api.v1.endpoints.documents import _report_period

    start, end = _report_period(date_from, date_to)
    summary, _scope = _report_scope(db, start, end, institution)
    return success_response(data=summary, request_id=getattr(request.state, "request_id", None))


@router.get("/reports/summary/export")
def export_platform_report_summary(
    date_from: str | None = None,
    date_to: str | None = None,
    file_format: str = Query("pdf", alias="format"),
    institution: str | None = Query(default=None, max_length=50),
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """The platform report as a file: PDF to read and print, Excel to work with, CSV to import elsewhere."""
    from fastapi.responses import Response

    from app.api.exports import check_file_format
    from app.api.v1.endpoints.documents import _report_period
    from app.services.audit import write_audit_log
    from app.services.tabular_export import XLSX_MEDIA_TYPE, summary_to_csv, summary_to_pdf, summary_to_xlsx

    file_format = check_file_format(file_format, ("pdf", "xlsx", "csv"))
    start, end = _report_period(date_from, date_to)
    summary, scope = _report_scope(db, start, end, institution)
    if file_format == "pdf":
        content, media_type = summary_to_pdf(summary, scope, generated_by=actor.email), "application/pdf"
    elif file_format == "xlsx":
        content, media_type = summary_to_xlsx(summary, scope, generated_by=actor.email), XLSX_MEDIA_TYPE
    else:
        content, media_type = summary_to_csv(summary, scope, generated_by=actor.email).encode("utf-8-sig"), "text/csv"
    period = summary["period"]
    write_audit_log(
        db, action="export.platform_report", target_type="platform", target_id=None,
        actor_user_id=actor.id, actor_role=actor.role.value,
        metadata={
            "format": file_format,
            "period": f"{period['from']}..{period['to']}",
            "institution": summary.get("institution", {}).get("code") or "all",
        },
    )
    db.commit()
    code = summary.get("institution", {}).get("code")
    stem = f"dvs_report_{code}" if code else "dvs_platform_report"
    filename = f"{stem}_{period['from']}_{period['to']}.{file_format}"
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/search")
def admin_global_search(
    request: Request,
    q: str = Query(default="", max_length=100),
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """One search box for the whole platform: institutions (name, code, email), users (email) and documents (number
    or holder name). A few of each, best first, so the console can jump straight to the right page."""
    term_text = q.strip()
    empty = {"institutions": [], "users": [], "documents": []}
    if len(term_text) < 2:
        return success_response(data=empty, request_id=getattr(request.state, "request_id", None))
    term = like_contains(term_text)
    limit = 6

    institutions = (
        db.query(InstitutionModel)
        .filter(or_(
            InstitutionModel.name.ilike(term, escape=LIKE_ESCAPE),
            InstitutionModel.code.ilike(term, escape=LIKE_ESCAPE),
            InstitutionModel.official_email.ilike(term, escape=LIKE_ESCAPE),
        ))
        .order_by(InstitutionModel.name)
        .limit(limit)
        .all()
    )
    users = (
        db.query(User)
        .filter(User.deleted_at.is_(None), User.email.ilike(term, escape=LIKE_ESCAPE))
        .order_by(User.email)
        .limit(limit)
        .all()
    )
    documents = (
        db.query(Document)
        .filter(
            Document.deleted_at.is_(None),
            or_(
                Document.public_document_id.ilike(term, escape=LIKE_ESCAPE),
                Document.holder_name.ilike(term, escape=LIKE_ESCAPE),
            ),
        )
        .order_by(Document.created_at.desc())
        .limit(limit)
        .all()
    )
    institution_ids = {u.institution_id for u in users if u.institution_id} | {d.institution_id for d in documents}
    names = dict(
        db.query(InstitutionModel.id, InstitutionModel.name).filter(InstitutionModel.id.in_(institution_ids)).all()
    ) if institution_ids else {}

    def _value(enum_or_text):
        return enum_or_text.value if hasattr(enum_or_text, "value") else str(enum_or_text)

    data = {
        "institutions": [
            {"id": str(i.id), "name": i.name, "code": i.code, "status": _value(i.status)} for i in institutions
        ],
        "users": [
            {
                "id": str(u.id),
                "email": u.email,
                "role": _value(u.role),
                "is_active": u.is_active,
                "institution_name": names.get(u.institution_id),
            }
            for u in users
        ],
        "documents": [
            {
                "public_document_id": d.public_document_id,
                "holder_name": d.holder_name,
                "document_type": d.document_type,
                "status": _value(d.status),
                "institution_name": names.get(d.institution_id),
            }
            for d in documents
        ],
    }
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/stats")
def get_stats(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    from sqlalchemy import case

    from app.services.stats_cache import get_admin_stats, set_admin_stats

    cached = get_admin_stats()
    if cached is not None:
        return success_response(
            data={**cached, "emails": _email_delivery_counts(db)},
            request_id=getattr(request.state, "request_id", None),
        )

    inst_row = (
        db.query(
            func.count(InstitutionModel.id),
            func.sum(case((InstitutionModel.status == InstitutionStatus.pending, 1), else_=0)),
            func.sum(case((InstitutionModel.status == InstitutionStatus.approved, 1), else_=0)),
            func.sum(case((InstitutionModel.status == InstitutionStatus.suspended, 1), else_=0)),
            func.sum(case((InstitutionModel.status == InstitutionStatus.needs_info, 1), else_=0)),
            func.sum(case((InstitutionModel.status == InstitutionStatus.archived, 1), else_=0)),
        )
        .one()
    )
    # Active = enabled and not soft-removed (soft-deleted rows keep is_active=False, but filter explicitly).
    active_users = (
        db.query(func.count(User.id))
        .filter(User.is_active.is_(True), User.deleted_at.is_(None))
        .scalar()
    )
    doc_row = (
        db.query(
            func.count(Document.id),
            func.sum(case((Document.status == DocumentStatus.active, 1), else_=0)),
            func.sum(case((Document.status == DocumentStatus.revoked, 1), else_=0)),
            func.sum(case((Document.status == DocumentStatus.disputed, 1), else_=0)),
            func.sum(case((Document.status == DocumentStatus.pending_approval, 1), else_=0)),
        )
        .filter(Document.deleted_at.is_(None))
        .one()
    )
    ver_row = (
        db.query(
            func.count(VerificationLog.id),
            func.sum(case((VerificationLog.outcome == OUTCOME_VERIFIED, 1), else_=0)),
            func.sum(case((VerificationLog.outcome == OUTCOME_NOT_FOUND, 1), else_=0)),
        )
        .one()
    )
    recent_verifications = db.query(VerificationLog).order_by(VerificationLog.checked_at.desc()).limit(10).all()

    data = {
        "institutions": {
            "total": int(inst_row[0] or 0),
            "pending": int(inst_row[1] or 0),
            "approved": int(inst_row[2] or 0),
            "suspended": int(inst_row[3] or 0),
            # Additive: together with the four above these now sum to "total".
            "needs_info": int(inst_row[4] or 0),
            "archived": int(inst_row[5] or 0),
        },
        "users": {
            "active": int(active_users or 0),
        },
        "documents": {
            "total": int(doc_row[0] or 0),
            "active": int(doc_row[1] or 0),
            "revoked": int(doc_row[2] or 0),
            "disputed": int(doc_row[3] or 0),
            "pending_approval": int(doc_row[4] or 0),
        },
        "verifications": {
            "total": int(ver_row[0] or 0),
            "verified": int(ver_row[1] or 0),
            "not_found": int(ver_row[2] or 0),
        },
        "recent_verifications": [
            {
                "document_id": v.public_document_id,
                "outcome": v.outcome,
                "ip": v.requester_ip,
                "checked_at": v.checked_at.isoformat(),
            }
            for v in recent_verifications
        ],
    }
    set_admin_stats(data)
    return success_response(
        data={**data, "emails": _email_delivery_counts(db)},
        request_id=getattr(request.state, "request_id", None),
    )


def _email_delivery_counts(db: Session) -> dict:
    """Live (never cached) outbox counts, so a mail problem shows up the moment it happens."""
    from app.models.outbox import EmailOutbox

    rows = (
        db.query(EmailOutbox.status, func.count(EmailOutbox.id))
        .filter(EmailOutbox.status.in_(("pending", "failed", "not_sent")))
        .group_by(EmailOutbox.status)
        .all()
    )
    counts = {status: int(n) for status, n in rows}
    return {status: counts.get(status, 0) for status in ("pending", "failed", "not_sent")}


@router.get("/institutions/analytics")
def get_multi_institution_analytics(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Aggregate per-institution breakdown and platform-wide 30-day issuance trend."""
    from sqlalchemy import case

    institutions = db.query(InstitutionModel).order_by(InstitutionModel.name.asc()).all()

    # Per-institution document stats
    doc_stats_raw = (
        db.query(
            Document.institution_id,
            func.count(Document.id).label("total_docs"),
            func.sum(case((Document.status == DocumentStatus.active, 1), else_=0)).label("active_docs"),
            func.sum(case((Document.status == DocumentStatus.pending_approval, 1), else_=0)).label("pending_docs"),
            func.sum(case((Document.status == DocumentStatus.revoked, 1), else_=0)).label("revoked_docs"),
            func.sum(case((Document.status == DocumentStatus.disputed, 1), else_=0)).label("disputed_docs"),
        )
        .filter(Document.deleted_at.is_(None))
        .group_by(Document.institution_id)
        .all()
    )
    doc_map = {row[0]: row for row in doc_stats_raw}

    # Student counts per institution
    student_counts_raw = (
        db.query(
            Student.institution_id,
            func.count(Student.id).label("total_students")
        )
        .group_by(Student.institution_id)
        .all()
    )
    student_map = {row[0]: int(row[1] or 0) for row in student_counts_raw}

    # Staff user counts per institution
    user_counts_raw = (
        db.query(
            User.institution_id,
            func.count(User.id).label("total_users")
        )
        .filter(User.institution_id.isnot(None))
        .group_by(User.institution_id)
        .all()
    )
    user_map = {row[0]: int(row[1] or 0) for row in user_counts_raw}

    institution_breakdown = []
    for inst in institutions:
        d_stat = doc_map.get(inst.id)
        institution_breakdown.append({
            "institution_id": str(inst.id),
            "name": inst.name,
            "code": inst.code,
            "status": inst.status.value,
            "total_documents": int(d_stat[1] or 0) if d_stat else 0,
            "active_documents": int(d_stat[2] or 0) if d_stat else 0,
            "pending_documents": int(d_stat[3] or 0) if d_stat else 0,
            "revoked_documents": int(d_stat[4] or 0) if d_stat else 0,
            "disputed_documents": int(d_stat[5] or 0) if d_stat else 0,
            "total_students": student_map.get(inst.id, 0),
            "total_staff": user_map.get(inst.id, 0),
            "trial_doc_quota": inst.trial_doc_quota,
            "docs_issued_count": inst.docs_issued_count,
            "selected_tier": inst.selected_tier,
        })

    # 30-day timeline: documents issued per day
    thirty_days_ago = datetime.now(timezone.utc) - timedelta(days=30)
    timeline_docs_raw = (
        db.query(
            func.date(Document.created_at).label("issue_date"),
            func.count(Document.id).label("count")
        )
        .filter(Document.created_at >= thirty_days_ago, Document.deleted_at.is_(None))
        .group_by(func.date(Document.created_at))
        .order_by(func.date(Document.created_at).asc())
        .all()
    )
    timeline_verifications_raw = (
        db.query(
            func.date(VerificationLog.checked_at).label("check_date"),
            func.count(VerificationLog.id).label("count")
        )
        .filter(VerificationLog.checked_at >= thirty_days_ago)
        .group_by(func.date(VerificationLog.checked_at))
        .order_by(func.date(VerificationLog.checked_at).asc())
        .all()
    )

    timeline_issuance = [{"date": str(row[0]), "count": int(row[1])} for row in timeline_docs_raw]
    timeline_verifications = [{"date": str(row[0]), "count": int(row[1])} for row in timeline_verifications_raw]

    return success_response(
        data={
            "total_institutions": len(institutions),
            "institutions": institution_breakdown,
            "trends": {
                "issuance_30d": timeline_issuance,
                "verifications_30d": timeline_verifications,
            },
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/platform-users")
def list_platform_users(
    request: Request,
    role: str | None = None,
    institution_id: UUID | None = None,
    is_active: bool | None = None,
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """List all platform-level and institutional users with filters and search."""
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)

    query = db.query(User)
    if role:
        try:
            enum_role = UserRole(role)
            query = query.filter(User.role == enum_role)
        except ValueError:
            pass

    if institution_id:
        query = query.filter(User.institution_id == institution_id)

    if is_active is not None:
        query = query.filter(User.is_active == is_active)

    if search:
        query = query.filter(User.email.ilike(like_contains(search.strip().lower()), escape=LIKE_ESCAPE))

    total = query.count()
    rows = query.order_by(User.id.desc()).offset(safe_offset).limit(safe_limit).all()

    return success_response(
        data={
            "total": total,
            "limit": safe_limit,
            "offset": safe_offset,
            "items": [
                {
                    "id": str(u.id),
                    "email": u.email,
                    "role": u.role.value if hasattr(u.role, "value") else str(u.role),
                    "institution_id": str(u.institution_id) if u.institution_id else None,
                    "institution_name": u.institution.name if u.institution else None,
                    "is_active": u.is_active,
                    "password_changed": u.password_changed_at is not None,
                }
                for u in rows
            ],
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/platform-users/{user_id}/toggle-active")
def toggle_platform_user_active(
    user_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Enable or disable a staff account. Same protections as /users/{id}/toggle."""
    target_user = db.query(User).filter(User.id == user_id, User.deleted_at.is_(None)).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")

    if target_user.id == actor.id:
        raise HTTPException(status_code=400, detail="Cannot deactivate your own super-admin account")
    if target_user.role == UserRole.super_admin:
        raise HTTPException(status_code=400, detail="Cannot disable a super admin account")

    target_user.is_active = not target_user.is_active
    # The audit row and the change are one transaction; a row written after the commit is rolled back at request end.
    write_audit_log(
        db=db,
        action=f"admin.user.{'activated' if target_user.is_active else 'deactivated'}",
        target_type="user",
        target_id=str(target_user.id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"email": target_user.email, "new_status": target_user.is_active},
    )
    db.commit()
    invalidate_admin_stats()  # active-user count changed

    return success_response(
        data={"id": str(target_user.id), "email": target_user.email, "is_active": target_user.is_active},
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/security-alerts")
def get_security_alerts(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Today's security signals for the admin overview dashboard."""
    from app.services.stats_cache import get_security_alerts as get_cached_alerts
    from app.services.stats_cache import set_security_alerts

    cached = get_cached_alerts()
    if cached is not None:
        return success_response(data=cached, request_id=getattr(request.state, "request_id", None))

    day_start = _today_start_utc()

    failed_logins_today = (
        db.query(AuditLog)
        .filter(AuditLog.action == "auth.login.failed", AuditLog.created_at >= day_start)
        .count()
    )
    login_blocks_today = (
        db.query(AuditLog)
        .filter(AuditLog.action == "auth.login.blocked", AuditLog.created_at >= day_start)
        .count()
    )
    tampered_today = (
        db.query(VerificationLog)
        .filter(VerificationLog.outcome == "TAMPERED", VerificationLog.checked_at >= day_start)
        .count()
    )
    probing_today = (
        db.query(VerificationLog)
        .filter(VerificationLog.outcome == "NOT_FOUND", VerificationLog.checked_at >= day_start)
        .count()
    )
    disputed_open = db.query(Document).filter(
        Document.status == DocumentStatus.disputed,
        Document.deleted_at.is_(None),
    ).count()
    chain = _verify_audit_chain_service(db)

    data = {
        "period_start": day_start.isoformat(),
        "failed_logins_today": failed_logins_today,
        "login_blocks_today": login_blocks_today,
        "tampered_verifications_today": tampered_today,
        "not_found_verifications_today": probing_today,
        "open_disputes": disputed_open,
        "audit_chain": chain,
    }
    set_security_alerts(data)
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


# ── Disputes ──────────────────────────────────────────────────────────────────

@router.get("/disputes")
def list_disputes(
    request: Request,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    base = (
        db.query(Document, InstitutionModel.name.label("institution_name"))
        .outerjoin(InstitutionModel, Document.institution_id == InstitutionModel.id)
        .filter(Document.status == DocumentStatus.disputed, Document.deleted_at.is_(None))
    )
    total = db.query(Document).filter(
        Document.status == DocumentStatus.disputed,
        Document.deleted_at.is_(None),
    ).count()
    rows = base.order_by(Document.last_modified_at.desc()).offset(safe_offset).limit(safe_limit).all()
    return success_response(
        data={
            "total": total,
            "limit": safe_limit,
            "offset": safe_offset,
            "items": [
                {
                    "public_document_id": doc.public_document_id,
                    "holder_name": doc.holder_name,
                    "document_type": doc.document_type,
                    "institution_name": inst_name or "Unknown",
                    "institution_id": str(doc.institution_id),
                    "revoke_reason": doc.revoke_reason,
                    "created_at": doc.created_at.isoformat(),
                    "last_modified_at": doc.last_modified_at.isoformat() if doc.last_modified_at else None,
                }
                for doc, inst_name in rows
            ],
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/disputes/{public_document_id}/resolve")
def resolve_dispute(
    public_document_id: str,
    request: Request,
    resolution_note: str = "",
    outcome: str = "reinstate",
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Decide a dispute on the platform's behalf: ``reinstate`` (default) the document or ``uphold`` the revocation."""
    if outcome not in {"reinstate", "uphold"}:
        raise HTTPException(status_code=400, detail="outcome must be 'reinstate' or 'uphold'")
    row = decide_dispute_record(
        db=db,
        actor=actor,
        public_document_id=public_document_id,
        uphold=outcome == "uphold",
        note=resolution_note,
    )
    return success_response(
        data={"status": "resolved", "outcome": outcome, "document_status": row.status.value, "public_document_id": public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


# ── Users ─────────────────────────────────────────────────────────────────────

@router.get("/users")
def list_all_users(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = (
        db.query(User, InstitutionModel.name.label("institution_name"))
        .outerjoin(InstitutionModel, User.institution_id == InstitutionModel.id)
        .filter(User.deleted_at.is_(None))
        .order_by(User.created_at.desc())
        .all()
    )
    return success_response(
        data=[
            {
                "id": str(u.id),
                "email": u.email,
                "role": u.role.value,
                "institution_name": inst_name,
                "is_active": u.is_active,
                "is_primary_admin": bool(getattr(u, "is_primary_admin", False)),
                "created_at": u.created_at.isoformat(),
            }
            for u, inst_name in rows
        ],
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/users/create", response_model=ApiResponse[InstitutionUserOut])
def create_institution_user(
    payload: CreateInstitutionUserRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    user = create_institution_user_service(
        db=db,
        institution_id=payload.institution_id,
        email=str(payload.email),
        password=payload.password,
        role=UserRole(payload.role),
        actor=actor,
    )
    return success_response(
        data={"status": "created", "email": user.email, "role": user.role.value},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/users/{user_id}/toggle")
def toggle_user_active(
    user_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    target = db.query(User).filter(User.id == user_id, User.deleted_at.is_(None)).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.role == UserRole.super_admin:
        raise HTTPException(status_code=400, detail="Cannot disable a super admin account")
    target.is_active = not target.is_active
    write_audit_log(
        db,
        action="user.disable" if not target.is_active else "user.enable",
        target_type="user",
        target_id=target.email,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
    )
    db.commit()
    invalidate_admin_stats()  # active-user count changed
    return success_response(
        data={"status": "disabled" if not target.is_active else "enabled", "user_id": str(user_id)},
        request_id=getattr(request.state, "request_id", None),
    )


class AdminChangeRolePayload(BaseModel):
    role: str


@router.patch("/users/{user_id}/role")
def admin_change_user_role(
    user_id: UUID,
    payload: AdminChangeRolePayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    from app.services.institution_user_service import change_institution_user_role

    try:
        new_role = UserRole(payload.role)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid role") from exc

    target = change_institution_user_role(
        db,
        actor=actor,
        user_id=user_id,
        new_role=new_role,
        allow_primary_change=True,
    )
    return success_response(
        data={"status": "role_updated", "email": target.email, "role": target.role.value},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/users/{user_id}/soft-delete")
def admin_soft_delete_user(
    user_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    from app.services.institution_user_service import soft_delete_institution_user

    target = soft_delete_institution_user(
        db,
        actor=actor,
        user_id=user_id,
        allow_primary_removal=True,
    )
    return success_response(
        data={"status": "soft_deleted", "email": target.email},
        request_id=getattr(request.state, "request_id", None),
    )


# ── Institutions — STATIC routes MUST come before dynamic /{institution_id} ──

def _institution_admin_row(row) -> dict:
    """Super-admin list/detail row including original registration details."""
    return {
        "id": str(row.id),
        "name": row.name,
        "code": row.code,
        "official_email": row.official_email,
        "status": row.status.value,
        "created_at": row.created_at.isoformat(),
        # Registration details are optional (legacy rows are blank), so read defensively.
        "registration_number": getattr(row, "registration_number", None),
        "phone_number": getattr(row, "phone_number", None),
        "physical_address": getattr(row, "physical_address", None),
        "applicant_name": getattr(row, "applicant_name", None),
        "applicant_role": getattr(row, "applicant_role", None),
        "institution_type": getattr(row, "institution_type", None),
        "accreditation_body": getattr(row, "accreditation_body", None),
        "website": getattr(row, "website", None),
        "has_accreditation_file": bool(getattr(row, "accreditation_file_key", None)),
        "accreditation_file_name": getattr(row, "accreditation_file_name", None),
    }


@router.get("/institutions/export")
def export_institutions(
    status: str | None = None,
    file_format: str = Query("csv", alias="format"),
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Every institution on the platform (or one status) as a CSV or Excel file, with its document and holder counts."""
    from app.api.exports import check_file_format, table_download

    file_format = check_file_format(file_format)
    query = db.query(InstitutionModel)
    if status:
        try:
            query = query.filter(InstitutionModel.status == InstitutionStatus(status))
        except ValueError:
            allowed = ", ".join(item.value for item in InstitutionStatus)
            raise HTTPException(status_code=400, detail=f"Status must be one of: {allowed}") from None
    institutions = query.order_by(InstitutionModel.name.asc()).all()

    documents = dict(
        db.query(Document.institution_id, func.count(Document.id)).filter(Document.deleted_at.is_(None)).group_by(Document.institution_id).all()
    )
    holders = dict(db.query(Student.institution_id, func.count(Student.id)).group_by(Student.institution_id).all())

    header = ["code", "name", "type", "status", "official_email", "accreditation_body", "registered", "documents", "holders"]
    rows = [
        [
            sanitize_csv_cell(inst.code),
            sanitize_csv_cell(inst.name),
            sanitize_csv_cell(inst.institution_type or ""),
            inst.status.value if hasattr(inst.status, "value") else str(inst.status),
            sanitize_csv_cell(inst.official_email or ""),
            sanitize_csv_cell(inst.accreditation_body or ""),
            inst.created_at.date().isoformat() if inst.created_at else "",
            documents.get(inst.id, 0),
            holders.get(inst.id, 0),
        ]
        for inst in institutions
    ]
    write_audit_log(
        db, action="export.institutions", target_type="export", target_id=status or "all",
        actor_user_id=actor.id, actor_role=actor.role.value, metadata={"rows": len(rows), "format": file_format},
    )
    db.commit()
    return table_download(file_format, header, rows, f"dvs_institutions_{datetime.now(timezone.utc).strftime('%Y%m%d')}", "Institutions")


@router.get("/institutions/all")
def list_all_institutions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = db.query(InstitutionModel).order_by(InstitutionModel.created_at.desc()).all()
    return success_response(
        data=[_institution_admin_row(r) for r in rows],
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/institutions/pending", response_model=ApiResponse[list[InstitutionAdminOut]])
def list_pending_institutions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = list_pending_institutions_service(db)
    data = [_institution_admin_row(row) for row in rows]
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/institutions/approved", response_model=ApiResponse[list[InstitutionAdminOut]])
def list_approved_institutions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = list_approved_institutions_service(db)
    data = [_institution_admin_row(row) for row in rows]
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/institutions/suspended", response_model=ApiResponse[list[InstitutionAdminOut]])
def list_suspended_institutions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = list_suspended_institutions_service(db)
    data = [_institution_admin_row(row) for row in rows]
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/institutions/archived", response_model=ApiResponse[list[InstitutionAdminOut]])
def list_archived_institutions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = list_archived_institutions_service(db)
    data = [_institution_admin_row(row) for row in rows]
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


# ── Dynamic institution route — MUST be after all static /institutions/* ─────

@router.get("/institutions/{institution_id}/accreditation-file")
def download_accreditation_file(
    institution_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """The applicant's accreditation document, for the super admin reviewing the application."""
    from fastapi.responses import Response

    from app.services.storage import storage

    inst = db.query(InstitutionModel).filter(InstitutionModel.id == institution_id).first()
    if not inst or not inst.accreditation_file_key:
        raise HTTPException(status_code=404, detail="No accreditation document was attached to this application.")
    data = storage().read(inst.accreditation_file_key)
    media_type = "application/pdf" if inst.accreditation_file_key.endswith(".pdf") else (
        "image/png" if inst.accreditation_file_key.endswith(".png") else "image/jpeg"
    )
    write_audit_log(
        db, action="institution.accreditation_file_viewed", target_type="institution", target_id=str(inst.id),
        actor_user_id=actor.id, actor_role=actor.role.value, metadata={},
    )
    db.commit()
    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Content-Disposition": 'inline; filename="accreditation' + os.path.splitext(inst.accreditation_file_key)[1] + '"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    )


@router.get("/institutions/{institution_id}")
def get_institution_detail(
    institution_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    inst = db.query(InstitutionModel).filter(InstitutionModel.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")
    users = db.query(User).filter(User.institution_id == institution_id).all()
    doc_count = db.query(Document).filter(Document.institution_id == institution_id, Document.deleted_at.is_(None)).count()
    active_docs = db.query(Document).filter(Document.institution_id == institution_id, Document.status == DocumentStatus.active, Document.deleted_at.is_(None)).count()
    revoked_docs = db.query(Document).filter(Document.institution_id == institution_id, Document.status == DocumentStatus.revoked, Document.deleted_at.is_(None)).count()
    disputed_docs = db.query(Document).filter(Document.institution_id == institution_id, Document.status == DocumentStatus.disputed, Document.deleted_at.is_(None)).count()
    student_count = db.query(Student).filter(Student.institution_id == institution_id).count()
    return success_response(
        data={
            "id": str(inst.id),
            "name": inst.name,
            "code": inst.code,
            "official_email": inst.official_email,
            "status": inst.status.value,
            "website": inst.website,
            "logo_url": inst.logo_url,
            "holder_label": inst.holder_label,
            "terms_agreed_at": inst.terms_agreed_at.isoformat() if inst.terms_agreed_at else None,
            "signing_key_created_at": inst.signing_key_created_at.isoformat() if inst.signing_key_created_at else None,
            "created_at": inst.created_at.isoformat(),
            "registration_number": inst.registration_number,
            "phone_number": inst.phone_number,
            "physical_address": inst.physical_address,
            "applicant_name": inst.applicant_name,
            "applicant_role": inst.applicant_role,
            "institution_type": inst.institution_type,
            "accreditation_body": inst.accreditation_body,
            "has_accreditation_file": bool(inst.accreditation_file_key),
            "accreditation_file_name": inst.accreditation_file_name,
            "stats": {
                "documents": doc_count,
                "active_documents": active_docs,
                "revoked_documents": revoked_docs,
                "disputed_documents": disputed_docs,
                "students": student_count,
                "users": len(users),
            },
            "users": [
                {
                    "id": str(u.id),
                    "email": u.email,
                    "role": u.role.value,
                    "is_active": u.is_active,
                    "created_at": u.created_at.isoformat(),
                }
                for u in users
            ],
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/institutions/{institution_id}/reject", response_model=ApiResponse[StatusResponse])
def reject_institution(
    institution_id: UUID,
    request: Request,
    reason: str = "",
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    reject_institution_service(db=db, institution_id=institution_id, actor=actor, reason=reason)
    return success_response(
        data={"status": "rejected", "institution_id": str(institution_id)},
        request_id=getattr(request.state, "request_id", None),
    )


class ApproveInstitutionPayload(BaseModel):
    reg_num_verified: bool = False
    phone_independently_verified: bool = False
    web_presence_verified: bool = False
    email_domain_verified: bool = False
    verification_notes: str | None = None


class RequestInfoPayload(BaseModel):
    message: str


@router.post("/institutions/{institution_id}/approve", response_model=ApiResponse[StatusResponse])
def approve_institution(
    institution_id: UUID,
    request: Request,
    payload: ApproveInstitutionPayload | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    p = payload or ApproveInstitutionPayload()
    approve_institution_service(
        db=db,
        institution_id=institution_id,
        actor=actor,
        reg_num_verified=p.reg_num_verified,
        phone_independently_verified=p.phone_independently_verified,
        web_presence_verified=p.web_presence_verified,
        email_domain_verified=p.email_domain_verified,
        verification_notes=p.verification_notes,
    )
    return success_response(
        data={"status": "approved", "institution_id": str(institution_id)},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/institutions/{institution_id}/request-more-info", response_model=ApiResponse[StatusResponse])
def request_more_info_institution(
    institution_id: UUID,
    payload: RequestInfoPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    from app.services.admin_service import (
        request_more_info_institution as request_info_service,
    )
    request_info_service(db=db, institution_id=institution_id, actor=actor, message=payload.message)
    return success_response(
        data={"status": "needs_info", "institution_id": str(institution_id)},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/institutions/{institution_id}/suspend", response_model=ApiResponse[StatusResponse])
def suspend_institution(
    institution_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    suspend_institution_service(db=db, institution_id=institution_id, actor=actor)
    return success_response(
        data={"status": "suspended", "institution_id": str(institution_id)},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/institutions/{institution_id}/reactivate", response_model=ApiResponse[StatusResponse])
def reactivate_institution(
    institution_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    reactivate_institution_service(db=db, institution_id=institution_id, actor=actor)
    return success_response(
        data={"status": "approved", "institution_id": str(institution_id)},
        request_id=getattr(request.state, "request_id", None),
    )


class ArchiveInstitutionPayload(BaseModel):
    reason: str = ""


@router.post("/institutions/{institution_id}/archive", response_model=ApiResponse[StatusResponse])
def archive_institution(
    institution_id: UUID,
    request: Request,
    payload: ArchiveInstitutionPayload | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    reason = payload.reason if payload else ""
    archive_institution_service(db=db, institution_id=institution_id, actor=actor, reason=reason)
    return success_response(
        data={"status": "archived", "institution_id": str(institution_id)},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/institutions/{institution_id}/restore", response_model=ApiResponse[StatusResponse])
def restore_institution(
    institution_id: UUID,
    request: Request,
    payload: ArchiveInstitutionPayload | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    reason = payload.reason if payload else ""
    restore_institution_service(db=db, institution_id=institution_id, actor=actor, reason=reason)
    return success_response(
        data={"status": "suspended", "institution_id": str(institution_id)},
        request_id=getattr(request.state, "request_id", None),
    )


class RotateKeyPayload(BaseModel):
    reason: str = ""


@router.post("/institutions/{institution_id}/rotate-key")
def rotate_institution_key(
    institution_id: UUID,
    request: Request,
    payload: RotateKeyPayload | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    reason = payload.reason if payload else ""
    res = rotate_institution_key_service(db=db, institution_id=institution_id, actor=actor, reason=reason)
    return success_response(
        data=res,
        request_id=getattr(request.state, "request_id", None),
    )


class RevokeKeyPayload(BaseModel):
    reason: str


@router.post("/institutions/{institution_id}/revoke-key")
def revoke_institution_key(
    institution_id: UUID,
    request: Request,
    payload: RevokeKeyPayload,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    res = revoke_institution_key_service(db=db, institution_id=institution_id, actor=actor, reason=payload.reason)
    return success_response(
        data=res,
        request_id=getattr(request.state, "request_id", None),
    )


@router.delete("/institutions/{institution_id}", response_model=ApiResponse[StatusResponse])
def delete_institution(
    institution_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    delete_institution_service(db=db, institution_id=institution_id, actor=actor)
    return success_response(
        data={"status": "deleted", "institution_id": str(institution_id)},
        request_id=getattr(request.state, "request_id", None),
    )


class AdminResetPasswordPayload(BaseModel):
    new_password: str = Field(..., min_length=10, max_length=128)


@router.post("/users/{user_id}/reset-password")
def admin_reset_user_password(
    user_id: UUID,
    payload: AdminResetPasswordPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    from app.services.admin_action_service import reset_institution_user_password

    target = reset_institution_user_password(db, actor, user_id, payload.new_password)
    return success_response(
        data={"status": "password_reset", "user_id": str(target.id), "email": target.email},
        request_id=getattr(request.state, "request_id", None),
    )


class AdminDocumentActionPayload(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)

    @field_validator("reason", mode="before")
    @classmethod
    def strip_reason(cls, value):
        return value.strip() if isinstance(value, str) else value


@router.post("/documents/{public_document_id}/revoke")
def admin_revoke_document(
    public_document_id: str,
    payload: AdminDocumentActionPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    from app.services.document_service import revoke_document_record

    row = revoke_document_record(db, actor, public_document_id, payload.reason)
    return success_response(
        data={"status": row.status.value, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/documents/{public_document_id}/force-approve")
def admin_force_approve_document(
    public_document_id: str,
    payload: AdminDocumentActionPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    from app.services.document_service import approve_document_record

    row = approve_document_record(db, actor, public_document_id, admin_reason=payload.reason)
    return success_response(
        data={"status": row.status.value, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


class AdminAssignPlanPayload(BaseModel):
    plan_slug: str = Field(..., min_length=2, max_length=40)
    is_comped: bool | None = None
    comp_reason: str | None = Field(None, max_length=255)


class AdminRecordPaymentPayload(BaseModel):
    plan_slug: str = Field(..., min_length=2, max_length=40)
    payment_method: str = Field(..., min_length=3, max_length=30)
    provider_reference: str = Field(..., min_length=3, max_length=255)
    amount_cents: int | None = Field(None, ge=0)
    notes: str | None = Field(None, max_length=500)


@router.get("/billing/payment-setup")
def admin_payment_setup(
    request: Request,
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Which payment settings are still missing on the server (names only, never the values)."""
    from app.services.payment_service import payment_setup_status

    return success_response(data=payment_setup_status(), request_id=getattr(request.state, "request_id", None))


@router.get("/billing")
def admin_billing_overview(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    return success_response(
        data=list_admin_billing(db),
        request_id=getattr(request.state, "request_id", None),
    )


class AdminUpdatePlanPayload(BaseModel):
    monthly_price_rwf: int | None = Field(None, ge=1, le=100_000_000)
    document_limit_monthly: int | None = Field(None, ge=1, le=1_000_000)
    user_limit: int | None = Field(None, ge=1, le=100_000)
    description: str | None = Field(None, max_length=500)
    is_selectable: bool | None = None


@router.patch("/billing/plans/{plan_slug}")
def admin_edit_plan(
    plan_slug: str,
    payload: AdminUpdatePlanPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Change a paid plan's price, limits or text. Takes effect immediately for everyone."""
    data = admin_update_plan(db, plan_slug.strip().lower(), actor=actor, **payload.model_dump(exclude_unset=True))
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.patch("/billing/institutions/{institution_id}/plan")
def admin_assign_institution_plan(
    institution_id: UUID,
    payload: AdminAssignPlanPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    data = admin_assign_plan(
        db,
        institution_id,
        payload.plan_slug.strip().lower(),
        is_comped=payload.is_comped,
        comp_reason=payload.comp_reason,
        actor=actor,
    )
    return success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/billing/institutions/{institution_id}/record-payment")
def admin_record_institution_payment(
    institution_id: UUID,
    payload: AdminRecordPaymentPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    data = record_manual_institution_payment(
        db,
        institution_id,
        payload.plan_slug.strip().lower(),
        payload.payment_method,
        payload.provider_reference,
        actor=actor,
        notes=payload.notes,
        amount_cents=payload.amount_cents,
    )
    return success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/billing/finance")
def admin_billing_finance(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    return success_response(
        data=get_admin_finance_summary(db),
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/support/messages")
def admin_support_messages(
    request: Request,
    unread_only: bool = False,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    return success_response(
        data=list_admin_support_messages(db, unread_only=unread_only),
        request_id=getattr(request.state, "request_id", None),
    )


@router.patch("/support/messages/{message_id}/read")
def admin_mark_support_read(
    message_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    data = mark_support_message_read(db, message_id, actor=actor)
    return success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )


class AdminSupportReplyPayload(BaseModel):
    body: str = Field(..., min_length=10, max_length=5000)


@router.post("/support/messages/{message_id}/reply")
def admin_reply_support_message(
    message_id: UUID,
    payload: AdminSupportReplyPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    data = reply_to_support_message(db, message_id, actor=actor, body=payload.body)
    return success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )


@router.delete("/support/messages/{message_id}")
def admin_delete_support_message(
    message_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Remove a message and everything said under it. The audit log keeps who did it and the subject, never the text."""
    from app.models.support import SupportMessage, SupportReply

    row = db.get(SupportMessage, message_id)
    if row is None:
        raise HTTPException(status_code=404, detail="That message was not found.")
    replies = db.query(SupportReply).filter(SupportReply.message_id == row.id).delete(synchronize_session=False)
    write_audit_log(
        db, action="support.message_deleted", target_type="support_message", target_id=str(row.id),
        actor_user_id=actor.id, actor_role=actor.role.value,
        metadata={"institution_id": str(row.institution_id), "subject": (row.subject or "")[:120], "replies": replies},
    )
    db.delete(row)
    db.commit()
    invalidate_admin_stats()
    return success_response(data={"status": "deleted"}, request_id=getattr(request.state, "request_id", None))


@router.get("/documents")
def admin_list_all_documents(
    request: Request,
    limit: int = 50,
    offset: int = 0,
    search: str | None = None,
    institution_id: str | None = None,
    status: str | None = None,
    document_type: str | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    from uuid import UUID

    from sqlalchemy import or_

    query = db.query(Document, InstitutionModel).join(
        InstitutionModel, Document.institution_id == InstitutionModel.id
    ).filter(Document.deleted_at.is_(None))

    if institution_id:
        try:
            inst_uuid = UUID(institution_id.strip())
            query = query.filter(Document.institution_id == inst_uuid)
        except ValueError:
            pass

    if status and status.strip():
        try:
            status_enum = DocumentStatus(status.strip())
            query = query.filter(Document.status == status_enum)
        except ValueError:
            pass

    if document_type and document_type.strip():
        query = query.filter(Document.document_type == document_type.strip().upper())

    if search and search.strip():
        term = like_contains(search)
        query = query.filter(
            or_(
                Document.public_document_id.ilike(term, escape=LIKE_ESCAPE),
                Document.holder_name.ilike(term, escape=LIKE_ESCAPE),
                Document.department.ilike(term, escape=LIKE_ESCAPE),
                InstitutionModel.name.ilike(term, escape=LIKE_ESCAPE),
            )
        )

    total = query.count()
    # SECURITY: Validate and cap pagination parameters to prevent DoS
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    rows = query.order_by(Document.created_at.desc()).offset(safe_offset).limit(safe_limit).all()

    items = []
    for doc, inst in rows:
        items.append({
            "id": str(doc.id),
            "public_document_id": doc.public_document_id,
            "institution_id": str(doc.institution_id),
            "institution_name": inst.name,
            "institution_status": inst.status.value,
            "revoke_reason": doc.revoke_reason,
            "holder_name": doc.holder_name,
            "document_type": doc.document_type,
            "department": doc.department,
            "issue_year": doc.issue_year,
            "grade_class": doc.grade_class,
            "status": doc.status.value,
            "student_id": str(doc.student_id) if doc.student_id else None,
            "has_source_file": bool(doc.file_object_key),
            "created_at": doc.created_at.isoformat(),
        })

    return success_response(
        data={
            "items": items,
            "total": total,
            "limit": safe_limit,
            "offset": safe_offset,
        },
        request_id=getattr(request.state, "request_id", None),
    )

