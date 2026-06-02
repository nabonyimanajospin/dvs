import csv
import io
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.database import get_db
from app.core.responses import success_response
from app.models.enums import UserRole
from app.models.logs import AuditLog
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
    suspend_institution as suspend_institution_service,
    reactivate_institution as reactivate_institution_service,
)

router = APIRouter()


class CreateInstitutionUserRequest(BaseModel):
    institution_id: UUID
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    role: Literal["institution_admin", "registrar", "auditor"]


@router.get("/audit-logs/verify-chain")
def verify_audit_chain(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    import hashlib
    rows = db.query(AuditLog).order_by(AuditLog.id.asc()).all()
    if not rows:
        return success_response(
            data={"status": "ok", "checked": 0, "message": "No audit log entries found."},
            request_id=getattr(request.state, "request_id", None),
        )

    broken_at = None
    prev_hash = None
    for row in rows:
        content = f"{prev_hash or 'GENESIS'}|{row.action}|{row.target_id or ''}|{row.metadata_json or ''}"
        expected = hashlib.sha256(content.encode()).hexdigest()
        if row.chain_hash != expected:
            broken_at = row.id
            break
        prev_hash = row.chain_hash

    if broken_at:
        return success_response(
            data={
                "status": "broken",
                "checked": rows.index(next(r for r in rows if r.id == broken_at)) + 1,
                "broken_at_id": broken_at,
                "message": "Audit chain integrity check FAILED. A log entry has been tampered with or deleted.",
            },
            request_id=getattr(request.state, "request_id", None),
        )

    return success_response(
        data={
            "status": "ok",
            "checked": len(rows),
            "message": f"Audit chain verified. All {len(rows)} entries are intact.",
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/audit-logs/export")
def export_audit_logs(
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    rows = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(5000).all()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "id",
        "created_at",
        "actor_user_id",
        "actor_role",
        "action",
        "target_type",
        "target_id",
        "metadata_json",
        "chain_hash",
    ])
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


@router.get("/stats")
def get_stats(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    from app.models.document import Document
    from app.models.logs import VerificationLog
    from app.models.institution import Institution

    total_institutions = db.query(Institution).count()
    pending_institutions = db.query(Institution).filter(Institution.status == "pending").count()
    approved_institutions = db.query(Institution).filter(Institution.status == "approved").count()
    suspended_institutions = db.query(Institution).filter(Institution.status == "suspended").count()
    total_documents = db.query(Document).count()
    active_documents = db.query(Document).filter(Document.status == "active").count()
    revoked_documents = db.query(Document).filter(Document.status == "revoked").count()
    total_verifications = db.query(VerificationLog).count()
    verified_count = db.query(VerificationLog).filter(VerificationLog.outcome == "VERIFIED").count()
    not_found_count = db.query(VerificationLog).filter(VerificationLog.outcome == "NOT_FOUND").count()

    recent_verifications = db.query(VerificationLog).order_by(
        VerificationLog.checked_at.desc()
    ).limit(10).all()

    return success_response(
        data={
            "institutions": {
                "total": total_institutions,
                "pending": pending_institutions,
                "approved": approved_institutions,
                "suspended": suspended_institutions,
            },
            "documents": {
                "total": total_documents,
                "active": active_documents,
                "revoked": revoked_documents,
            },
            "verifications": {
                "total": total_verifications,
                "verified": verified_count,
                "not_found": not_found_count,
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
        },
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


@router.post("/institutions/{institution_id}/approve", response_model=ApiResponse[StatusResponse])
def approve_institution(
    institution_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    approve_institution_service(db=db, institution_id=institution_id, actor=actor)
    return success_response(
        data={"status": "approved", "institution_id": str(institution_id)},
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
