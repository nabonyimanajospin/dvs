import csv
import hashlib
import io
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field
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
from app.schemas.institution import InstitutionOut, InstitutionUserOut
from app.services.admin_service import (
    approve_institution as approve_institution_service,
    create_institution_user as create_institution_user_service,
    delete_institution as delete_institution_service,
    list_approved_institutions as list_approved_institutions_service,
    list_pending_institutions as list_pending_institutions_service,
    list_suspended_institutions as list_suspended_institutions_service,
    list_archived_institutions as list_archived_institutions_service,
    reject_institution as reject_institution_service,
    suspend_institution as suspend_institution_service,
    reactivate_institution as reactivate_institution_service,
    archive_institution as archive_institution_service,
    rotate_institution_key as rotate_institution_key_service,
    revoke_institution_key as revoke_institution_key_service,
)
from app.services.audit import write_audit_log, verify_audit_chain as _verify_audit_chain_service
from app.services.billing_service import admin_assign_plan, get_admin_finance_summary, list_admin_billing, record_manual_institution_payment
from app.services.bulk_document_service import sanitize_csv_cell
from app.services.support_service import list_admin_support_messages, mark_support_message_read
from app.services.document_service import resolve_dispute_record
from app.services.verification_service import OUTCOME_VERIFIED, OUTCOME_NOT_FOUND

router = APIRouter()


def _today_start_utc() -> datetime:
    now = datetime.now(timezone.utc)
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


class CreateInstitutionUserRequest(BaseModel):
    institution_id: UUID
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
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
        query = query.filter(AuditLog.target_id.ilike(f"%{target_id}%"))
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
        query = query.filter(AuditLog.target_id.ilike(f"%{target_id}%"))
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

@router.get("/stats")
def get_stats(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    from sqlalchemy import case, func

    from app.services.stats_cache import get_admin_stats, set_admin_stats

    cached = get_admin_stats()
    if cached is not None:
        return success_response(data=cached, request_id=getattr(request.state, "request_id", None))

    inst_row = (
        db.query(
            func.count(InstitutionModel.id),
            func.sum(case((InstitutionModel.status == InstitutionStatus.pending, 1), else_=0)),
            func.sum(case((InstitutionModel.status == InstitutionStatus.approved, 1), else_=0)),
            func.sum(case((InstitutionModel.status == InstitutionStatus.suspended, 1), else_=0)),
        )
        .one()
    )
    doc_row = (
        db.query(
            func.count(Document.id),
            func.sum(case((Document.status == DocumentStatus.active, 1), else_=0)),
            func.sum(case((Document.status == DocumentStatus.revoked, 1), else_=0)),
            func.sum(case((Document.status == DocumentStatus.disputed, 1), else_=0)),
            func.sum(case((Document.status == DocumentStatus.pending_approval, 1), else_=0)),
        )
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
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/institutions/analytics")
def get_multi_institution_analytics(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Aggregate per-institution breakdown and platform-wide 30-day issuance trend."""
    from sqlalchemy import case, func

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
        .filter(Document.created_at >= thirty_days_ago)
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
        query = query.filter(User.email.ilike(f"%{search.strip().lower()}%"))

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
    """Enable or disable any platform user account."""
    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")

    if target_user.id == actor.id:
        raise HTTPException(status_code=400, detail="Cannot deactivate your own super-admin account")

    target_user.is_active = not target_user.is_active
    db.commit()

    write_audit_log(
        db=db,
        action=f"admin.user.{'activated' if target_user.is_active else 'deactivated'}",
        target_type="user",
        target_id=str(target_user.id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"email": target_user.email, "new_status": target_user.is_active},
    )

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
    from app.services.stats_cache import get_security_alerts as get_cached_alerts, set_security_alerts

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
    disputed_open = db.query(Document).filter(Document.status == DocumentStatus.disputed).count()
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
        .filter(Document.status == DocumentStatus.disputed)
    )
    total = db.query(Document).filter(Document.status == DocumentStatus.disputed).count()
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
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    resolve_dispute_record(
        db=db,
        public_document_id=public_document_id,
        actor=actor,
        resolution_note=resolution_note,
    )
    return success_response(
        data={"status": "resolved", "public_document_id": public_document_id},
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
    target = db.query(User).filter(User.id == user_id).first()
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
    return success_response(
        data={"status": "disabled" if not target.is_active else "enabled", "user_id": str(user_id)},
        request_id=getattr(request.state, "request_id", None),
    )


# ── Institutions — STATIC routes MUST come before dynamic /{institution_id} ──

@router.get("/institutions/all")
def list_all_institutions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = db.query(InstitutionModel).order_by(InstitutionModel.created_at.desc()).all()
    return success_response(
        data=[
            {
                "id": str(r.id),
                "name": r.name,
                "code": r.code,
                "official_email": r.official_email,
                "status": r.status.value,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ],
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/institutions/pending", response_model=ApiResponse[list[InstitutionOut]])
def list_pending_institutions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = list_pending_institutions_service(db)
    data = [
        {
            "id": str(row.id),
            "name": row.name,
            "code": row.code,
            "official_email": row.official_email,
            "status": row.status.value,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/institutions/approved", response_model=ApiResponse[list[InstitutionOut]])
def list_approved_institutions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = list_approved_institutions_service(db)
    data = [
        {
            "id": str(row.id),
            "name": row.name,
            "code": row.code,
            "official_email": row.official_email,
            "status": row.status.value,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/institutions/suspended", response_model=ApiResponse[list[InstitutionOut]])
def list_suspended_institutions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = list_suspended_institutions_service(db)
    data = [
        {
            "id": str(row.id),
            "name": row.name,
            "code": row.code,
            "official_email": row.official_email,
            "status": row.status.value,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/institutions/archived", response_model=ApiResponse[list[InstitutionOut]])
def list_archived_institutions(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = list_archived_institutions_service(db)
    data = [
        {
            "id": str(row.id),
            "name": row.name,
            "code": row.code,
            "official_email": row.official_email,
            "status": row.status.value,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


# ── Dynamic institution route — MUST be after all static /institutions/* ─────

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
    doc_count = db.query(Document).filter(Document.institution_id == institution_id).count()
    active_docs = db.query(Document).filter(Document.institution_id == institution_id, Document.status == DocumentStatus.active).count()
    revoked_docs = db.query(Document).filter(Document.institution_id == institution_id, Document.status == DocumentStatus.revoked).count()
    disputed_docs = db.query(Document).filter(Document.institution_id == institution_id, Document.status == DocumentStatus.disputed).count()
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
    from app.services.admin_service import request_more_info_institution as request_info_service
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
    new_password: str = Field(..., min_length=8, max_length=128)


@router.post("/users/{user_id}/reset-password")
def admin_reset_user_password(
    user_id: UUID,
    payload: AdminResetPasswordPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Super admin sets a new temporary password for any non-super-admin user."""
    from app.core.security import hash_password
    from app.services.refresh_session_service import revoke_user_sessions

    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.role == UserRole.super_admin:
        raise HTTPException(status_code=400, detail="Cannot reset another super admin's password")
    if target.id == actor.id:
        raise HTTPException(status_code=400, detail="Use the Security tab to change your own password")

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    target.password_hash = hash_password(payload.new_password)
    target.password_changed_at = now
    # Force the user to change password on next login
    revoke_user_sessions(db, target.id)

    write_audit_log(
        db,
        action="admin.user.password_reset",
        target_type="user",
        target_id=target.email,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"target_user_id": str(target.id), "target_email": target.email},
    )
    db.commit()
    return success_response(
        data={"status": "password_reset", "user_id": str(target.id), "email": target.email},
        request_id=getattr(request.state, "request_id", None),
    )


class AdminRevokeDocumentPayload(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)


@router.post("/documents/{public_document_id}/revoke")
def admin_revoke_document(
    public_document_id: str,
    payload: AdminRevokeDocumentPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Super admin revokes any document platform-wide regardless of institution."""
    from app.models.enums import DocumentStatus
    from app.services.verify_cache import invalidate_verify_cache
    from app.services.stats_cache import invalidate_institution_stats

    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status == DocumentStatus.revoked:
        raise HTTPException(status_code=400, detail="Document is already revoked")
    if row.status == DocumentStatus.expired:
        raise HTTPException(status_code=400, detail="Cannot revoke an expired document")

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    row.status = DocumentStatus.revoked
    row.revoke_reason = payload.reason.strip()
    row.revoked_at = now
    row.last_modified_at = now
    row.last_modified_by = actor.id

    write_audit_log(
        db,
        action="admin.document.revoke",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"reason": payload.reason.strip(), "institution_id": str(row.institution_id)},
    )
    db.commit()
    invalidate_verify_cache(public_document_id)
    if row.institution_id:
        invalidate_institution_stats(str(row.institution_id))

    return success_response(
        data={"status": "revoked", "public_document_id": public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/documents/{public_document_id}/force-approve")
def admin_force_approve_document(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Super admin force-approves a pending document, bypassing maker-checker."""
    from app.models.enums import DocumentStatus
    from app.services.verify_cache import invalidate_verify_cache
    from app.services.stats_cache import invalidate_institution_stats
    from app.services.document_service import _stamp_pdf_or_raise, _safe_storage_id
    from app.services.file_integrity import sha256_bytes
    from app.services.qr import generate_qr_bytes
    from app.services.signing import freeze_credential_snapshot, sign_document_for_institution
    from app.services.storage import storage
    from app.services.upload_validation import validate_pdf_content
    from app.services.evidence_metadata import metadata_canonical_hash
    from urllib.parse import quote

    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status != DocumentStatus.pending_approval:
        raise HTTPException(status_code=400, detail=f"Document is not pending approval (status: {row.status.value})")
    if not row.file_object_key:
        raise HTTPException(status_code=422, detail="Cannot approve: original PDF is missing from this document")

    storage_backend = storage()
    try:
        content = storage_backend.read(row.file_object_key)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Document storage temporarily unavailable") from exc

    validate_pdf_content(content)
    if row.file_sha256 and sha256_bytes(content) != row.file_sha256:
        raise HTTPException(status_code=409, detail="PDF integrity check failed — stored file has changed since registration")

    verify_url = f"{settings.VERIFY_BASE_URL}/{quote(public_document_id, safe='')}"
    qr_bytes = generate_qr_bytes(verify_url)
    safe_file_id = _safe_storage_id(public_document_id)
    meta = row.document_metadata or {}
    qr_pos = meta.get("qr_position", "bottom_right")

    stamped_pdf_key, stamped_hash = _stamp_pdf_or_raise(
        content=content,
        qr_bytes=qr_bytes,
        public_id=public_document_id,
        storage_backend=storage_backend,
        safe_file_id=safe_file_id,
        position=qr_pos,
    )

    inst = db.query(InstitutionModel).filter(InstitutionModel.id == row.institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    meta_hash = metadata_canonical_hash(row.document_metadata or {})
    row.credential_snapshot = freeze_credential_snapshot(
        public_document_id=public_document_id,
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
        institution_code=inst.code,
        academic_records=[],
    )
    row.snapshot_version = 2
    row.signature = sign_document_for_institution(
        db=db,
        institution=inst,
        public_document_id=public_document_id,
        holder_name=row.holder_name,
        document_type=row.document_type,
        department=row.department,
        issue_year=row.issue_year,
        file_sha256=stamped_hash,
        metadata_hash=meta_hash,
        credential_snapshot=row.credential_snapshot,
    )
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    row.stamped_pdf_key = stamped_pdf_key
    row.stamped_file_sha256 = stamped_hash
    row.qr_code_path = f"{safe_file_id}_qr.png"
    row.status = DocumentStatus.active
    row.last_modified_at = now
    row.last_modified_by = actor.id

    from app.services.trial_service import atomic_increment_document_count
    atomic_increment_document_count(db, inst)

    write_audit_log(
        db,
        action="admin.document.force_approve",
        target_type="document",
        target_id=public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"institution_id": str(row.institution_id), "note": "Force-approved by super admin"},
    )
    db.commit()
    invalidate_verify_cache(public_document_id)
    if row.institution_id:
        invalidate_institution_stats(str(row.institution_id))

    return success_response(
        data={"status": "active", "public_document_id": public_document_id},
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
    from sqlalchemy import or_
    from uuid import UUID

    query = db.query(Document, InstitutionModel).join(
        InstitutionModel, Document.institution_id == InstitutionModel.id
    )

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
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Document.public_document_id.ilike(term),
                Document.holder_name.ilike(term),
                Document.department.ilike(term),
                InstitutionModel.name.ilike(term),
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

