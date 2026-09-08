import csv
import hashlib
import io
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field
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
    reject_institution as reject_institution_service,
    suspend_institution as suspend_institution_service,
    reactivate_institution as reactivate_institution_service,
)
from app.services.audit import write_audit_log
from app.services.billing_service import admin_assign_plan, get_admin_finance_summary, list_admin_billing, record_manual_institution_payment
from app.services.support_service import list_admin_support_messages, mark_support_message_read
from app.services.document_service import resolve_dispute_record
from app.services.verification_service import OUTCOME_VERIFIED, OUTCOME_NOT_FOUND

router = APIRouter()


def _audit_chain_summary(db: Session) -> dict:
    """Return audit log chain integrity status without exposing broken entry details in alerts."""
    from app.services.stats_cache import get_audit_chain, set_audit_chain

    cached = get_audit_chain()
    if cached is not None:
        return cached

    CHUNK = 500
    total_checked = 0
    broken_at = None
    prev_hash = None
    offset = 0

    while True:
        chunk = (
            db.query(AuditLog)
            .order_by(AuditLog.id.asc())
            .offset(offset)
            .limit(CHUNK)
            .all()
        )
        if not chunk:
            break
        for row in chunk:
            content = f"{prev_hash or 'GENESIS'}|{row.action}|{row.target_id or ''}|{row.metadata_json or ''}"
            expected = hashlib.sha256(content.encode()).hexdigest()
            if row.chain_hash != expected:
                broken_at = row.id
                break
            prev_hash = row.chain_hash
            total_checked += 1
        if broken_at:
            break
        offset += CHUNK

    if total_checked == 0 and not broken_at:
        result = {"status": "ok", "checked": 0, "message": "No audit log entries found."}
    elif broken_at:
        result = {
            "status": "broken",
            "checked": total_checked + 1,
            "broken_at_id": broken_at,
            "message": "Audit chain integrity check FAILED.",
        }
    else:
        result = {
            "status": "ok",
            "checked": total_checked,
            "message": f"Audit chain verified. All {total_checked} entries are intact.",
        }
    set_audit_chain(result)
    return result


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
def verify_audit_chain(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    summary = _audit_chain_summary(db)
    return success_response(
        data=summary,
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/audit-logs/export")
def export_audit_logs(
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    # SECURITY: Add pagination to prevent exporting entire audit log in one request
    from app.core.config import settings
    max_export = 10000  # Max rows to export in one CSV
    rows = (
        db.query(AuditLog)
        .order_by(AuditLog.created_at.desc())
        .limit(max_export)
        .all()
    )
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["id", "created_at", "actor_user_id", "actor_role", "action", "target_type", "target_id", "metadata_json", "chain_hash"])
    for row in rows:
        writer.writerow([
            row.id,
            row.created_at.isoformat(),
            str(row.actor_user_id) if row.actor_user_id else "",
            row.actor_role or "",
            row.action,
            row.target_type,
            row.target_id or "",
            row.metadata_json or "",
            row.chain_hash or "",
        ])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=dvs_audit_logs.csv"},
    )


@router.get("/audit-logs")
def list_audit_logs(
    request: Request,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    total = db.query(AuditLog).count()
    rows = (
        db.query(AuditLog)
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
    chain = _audit_chain_summary(db)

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

