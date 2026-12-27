from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.api.deps import require_active_roles, require_compliant_roles
from app.core.config import settings
from app.core.database import get_db
from app.core.responses import success_response
from app.models.enums import UserRole
from app.models.institution import Institution
from app.models.user import User
from app.schemas.common import ApiResponse
from app.schemas.institution import (
    InstitutionCreate,
    InstitutionOut,
    InstitutionSettingsUpdate,
)
from app.services.audit import write_audit_log
from app.services.billing_service import (
    create_institution_plan_checkout,
    get_institution_billing,
)
from app.services.institution_service import (
    create_institution_request,
    update_institution_settings,
    upload_institution_logo,
)
from app.services.rate_limit import InMemoryRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter
from app.services.stats_cache import invalidate_admin_stats
from app.services.support_service import (
    create_support_message,
    list_institution_support_messages,
    mark_support_replies_read,
)
from app.services.upload_validation import MAX_LOGO_BYTES, read_upload_bytes
from app.services.user_profile import build_current_user_payload

router = APIRouter()

_registration_limiter = (
    RedisRateLimiter(max_requests=5, window_seconds=3600)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=5, window_seconds=3600)
)


@router.post("/request", response_model=ApiResponse[InstitutionOut])
def request_institution(payload: InstitutionCreate, request: Request, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    if not _registration_limiter.allow_request(f"institution_register:{client_ip}"):
        from fastapi import HTTPException
        raise HTTPException(status_code=429, detail="Too many registration attempts. Try again later.")

    row = create_institution_request(db, payload)
    return success_response(
        data={
            "id": str(row.id),
            "name": row.name,
            "code": row.code,
            "official_email": row.official_email,
            "status": row.status.value,
            "created_at": row.created_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/request/{institution_id}/accreditation-file")
async def upload_accreditation_file(
    institution_id: UUID,
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """The applicant attaches their accreditation document right after applying.

    The application id is a long random value that only the applicant received, the application
    must still be pending, and only one document is accepted.
    """
    from app.models.institution import Institution
    from app.services.institution_service import ACCREDITATION_MAX_BYTES, attach_accreditation_file

    client_ip = request.client.host if request.client else "unknown"
    if not _registration_limiter.allow_request(f"institution_file:{client_ip}"):
        raise HTTPException(status_code=429, detail="Too many attempts. Try again later.")
    row = db.query(Institution).filter(Institution.id == institution_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Application not found.")
    content = await file.read(ACCREDITATION_MAX_BYTES + 1)
    attach_accreditation_file(db, row, file.filename or "document", content)
    return success_response(data={"attached": True}, request_id=getattr(request.state, "request_id", None))


class AgreeTermsPayload(BaseModel):
    selected_tier: str | None = Field(default="starter", description="Selected tier key: starter, growth, institutional")


@router.get("/pricing-tiers")
def get_pricing_tiers(db: Session = Depends(get_db)):
    """Return active pricing tiers from database with both monthly and annual breakdowns."""
    from app.services.trial_service import seed_default_pricing_tiers
    tiers = seed_default_pricing_tiers(db)
    items = []
    for t in tiers:
        items.append({
            "id": str(t.id),
            "tier_key": t.slug,
            "name": t.name,
            "description": t.description,
            "price_rwf_monthly": int(t.price_annual_rwf // 10),
            "price_rwf_annual": t.price_annual_rwf,
            "doc_quota_monthly": t.document_limit_monthly or 0,
            "doc_quota_annual": (t.document_limit_monthly or 0) * 12,
            "overage_per_doc_rwf": t.overage_per_doc_rwf,
        })
    return success_response(data={"items": items})



@router.post("/agree-terms")
def agree_terms(
    request: Request,
    payload: AgreeTermsPayload | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_active_roles(UserRole.institution_admin)),
):
    from app.models.institution import Institution
    from app.services.trial_service import initialize_institution_trial

    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    if not inst:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Institution not found")

    selected_tier = (payload.selected_tier if payload and payload.selected_tier else "starter").lower()

    if not inst.trial_start_date:
        initialize_institution_trial(db, inst, selected_tier, actor)

    if inst.terms_agreed_at:
        return success_response(
            data={
                "status": "already_agreed",
                "user": build_current_user_payload(db, actor),
            },
            request_id=getattr(request.state, "request_id", None),
        )

    client_ip = request.client.host if request.client else "unknown"
    inst.terms_agreed_at = datetime.now(timezone.utc).replace(tzinfo=None)
    inst.terms_agreed_ip = client_ip
    write_audit_log(
        db,
        action="institution.terms_agreed",
        target_type="institution",
        target_id=str(inst.id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"ip": client_ip, "selected_tier": selected_tier},
    )
    db.commit()
    return success_response(
        data={
            "status": "agreed",
            "user": build_current_user_payload(db, actor),
        },
        request_id=getattr(request.state, "request_id", None),
    )


class ClaimPaymentSchema(BaseModel):
    selected_tier: str = "starter"
    selected_interval: str = "monthly"
    momo_reference: str = Field(min_length=2, max_length=100)
    payer_name: str | None = Field(default=None, max_length=150)
    note: str | None = Field(default=None, max_length=2000)


@router.post("/claim-payment")
def claim_payment(
    payload: ClaimPaymentSchema,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_active_roles(UserRole.institution_admin)),
):
    """Allow institution admin to self-report a MoMo payment reference.

    SECURITY (A10): Requires institution_admin role via require_active_roles —
    identical gate to /agree-terms. The previous get_current_user guard allowed
    any authenticated staff member (maker, checker) to call this endpoint.
    """
    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    from app.services.trial_service import submit_payment_claim
    updated_inst = submit_payment_claim(
        db=db,
        institution=inst,
        selected_tier=payload.selected_tier,
        selected_interval=payload.selected_interval,
        momo_reference=payload.momo_reference,
        payer_name=payload.payer_name,
        note=payload.note,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
    )

    return success_response(
        data={
            "status": "payment_claimed",
            "message": "Thanks — we've received your payment notice and will confirm shortly.",
            "payment_claim_reference": updated_inst.payment_claim_reference,
            "paid_status": updated_inst.paid_status,
        },
        request_id=getattr(request.state, "request_id", None),
    )




@router.get("/users")
def list_institution_users(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    from app.models.user import User as UserModel
    from app.services.delegation_service import list_institution_delegations

    rows = (
        db.query(UserModel)
        .filter(
            UserModel.institution_id == actor.institution_id,
            UserModel.deleted_at.is_(None),
        )
        .order_by(UserModel.created_at.asc())
        .all()
    )
    delegations = []
    if actor.institution_id:
        for d in list_institution_delegations(db, actor.institution_id):
            if d.revoked_at is not None:
                continue
            delegations.append(
                {
                    "id": str(d.id),
                    "grantee_user_id": str(d.grantee_user_id),
                    "grantor_user_id": str(d.grantor_user_id),
                    "expires_at": d.expires_at.isoformat(),
                    "created_at": d.created_at.isoformat(),
                }
            )
    return success_response(
        data={
            "users": [
                {
                    "id": str(u.id),
                    "email": u.email,
                    "role": u.role.value,
                    "is_active": u.is_active,
                    "is_primary_admin": bool(getattr(u, "is_primary_admin", False)),
                    "created_at": u.created_at.isoformat(),
                }
                for u in rows
            ],
            "delegations": delegations,
            "actor_is_primary_admin": bool(getattr(actor, "is_primary_admin", False)),
        },
        request_id=getattr(request.state, "request_id", None),
    )


class CreateInstitutionStaffPayload(BaseModel):
    email: EmailStr = Field(..., max_length=200)
    role: str = Field(..., description="registrar or auditor")


@router.post("/users")
def create_institution_staff(
    payload: CreateInstitutionStaffPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    from app.services.institution_user_service import create_institution_staff_user

    try:
        role = UserRole(payload.role)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid role") from exc

    user, email_sent = create_institution_staff_user(
        db,
        actor=actor,
        email=str(payload.email),
        role=role,
    )
    return success_response(
        data={
            "status": "created",
            "email": user.email,
            "role": user.role.value,
            "email_sent": email_sent,
            "message": (
                "A temporary password has been emailed to the new user."
                if email_sent
                else "The account was created but the email could not be sent. Use Reset password to send a new one."
            ),
        },
        request_id=getattr(request.state, "request_id", None),
    )


class ChangeInstitutionUserRolePayload(BaseModel):
    role: str


@router.patch("/users/{user_id}/role")
def change_institution_user_role_endpoint(
    user_id: UUID,
    payload: ChangeInstitutionUserRolePayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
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
        allow_primary_change=False,
    )
    return success_response(
        data={"status": "role_updated", "email": target.email, "role": target.role.value},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/users/{user_id}/soft-delete")
def soft_delete_institution_user_endpoint(
    user_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    from app.services.institution_user_service import soft_delete_institution_user

    target = soft_delete_institution_user(
        db,
        actor=actor,
        user_id=user_id,
        allow_primary_removal=False,
    )
    return success_response(
        data={"status": "soft_deleted", "email": target.email},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/users/{user_id}/toggle")
def toggle_institution_user(
    user_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    from app.models.user import User as UserModel
    target = db.query(UserModel).filter(
        UserModel.id == user_id,
        UserModel.institution_id == actor.institution_id,
        UserModel.deleted_at.is_(None),
    ).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found in your institution")
    if target.id == actor.id:
        raise HTTPException(status_code=400, detail="You cannot disable your own account")
    if getattr(target, "is_primary_admin", False):
        raise HTTPException(
            status_code=403,
            detail="The primary administrator cannot be disabled by institution staff",
        )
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
    invalidate_admin_stats()  # platform active-user count changed
    return success_response(
        data={"status": "disabled" if not target.is_active else "enabled"},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/users/{user_id}/reset-password")
def reset_institution_user_password(
    user_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    from app.services.institution_user_service import reset_staff_password

    target, email_sent = reset_staff_password(db, actor=actor, user_id=user_id)
    # The temporary password goes only to the person's own email address; it is never returned here.
    return success_response(
        data={
            "status": "password_reset",
            "email_sent": email_sent,
            "message": (
                "A temporary password has been sent to the user's email."
                if email_sent
                else "The password was reset but the email could not be sent. Try Reset password again."
            ),
        },
        request_id=getattr(request.state, "request_id", None),
    )


class GrantDelegationPayload(BaseModel):
    grantee_user_id: UUID
    expires_at: datetime


@router.post("/users/delegations")
def grant_user_delegation(
    payload: GrantDelegationPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    from app.services.delegation_service import grant_admin_delegation

    # Primary-only enforced inside grant_admin_delegation (real role + is_primary_admin).
    row = grant_admin_delegation(
        db,
        actor=actor,
        grantee_user_id=payload.grantee_user_id,
        expires_at=payload.expires_at,
    )
    return success_response(
        data={
            "status": "granted",
            "id": str(row.id),
            "grantee_user_id": str(row.grantee_user_id),
            "expires_at": row.expires_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/users/delegations/{delegation_id}/revoke")
def revoke_user_delegation(
    delegation_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    from app.services.delegation_service import revoke_admin_delegation

    row = revoke_admin_delegation(db, actor=actor, delegation_id=delegation_id)
    return success_response(
        data={"status": "revoked", "id": str(row.id)},
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/settings")
def get_institution_settings(
    request: Request,
    db: Session = Depends(get_db),
    # Everyone at the institution may read these: issuing uses the holder label and the usual QR corner.
    # Only an institution admin may change them (the PATCH and logo routes).
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    from fastapi import HTTPException

    from app.models.institution import Institution
    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")
    return success_response(
        data={
            "id": str(inst.id),
            "name": inst.name,
            "code": inst.code,
            "official_email": inst.official_email,
            "has_students": inst.has_students,
            "has_courses": inst.has_courses,
            "has_grades": inst.has_grades,
            "holder_label": inst.holder_label,
            "default_evidence_type": inst.default_evidence_type,
            "default_qr_position": getattr(inst, "default_qr_position", "bottom_right") or "bottom_right",
            "logo_url": inst.logo_url,
            "website": inst.website,
            "allow_public_pdf": inst.allow_public_pdf,
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/settings/logo")
def post_institution_logo(
    request: Request,
    logo_file: UploadFile = File(...),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    content = read_upload_bytes(logo_file, max_bytes=MAX_LOGO_BYTES)
    inst = upload_institution_logo(db=db, actor=actor, content=content)
    return success_response(
        data={
            "id": str(inst.id),
            "name": inst.name,
            "code": inst.code,
            "has_students": inst.has_students,
            "has_courses": inst.has_courses,
            "has_grades": inst.has_grades,
            "holder_label": inst.holder_label,
            "default_evidence_type": inst.default_evidence_type,
            "default_qr_position": getattr(inst, "default_qr_position", "bottom_right") or "bottom_right",
            "logo_url": inst.logo_url,
            "website": inst.website,
            "allow_public_pdf": inst.allow_public_pdf,
        },
        request_id=getattr(request.state, "request_id", None),
    )


def _key_fingerprint(public_key_pem: str | None) -> str | None:
    """A short, stable name for a public key: SHA-256 of its DER form, as pairs of hex digits."""
    if not public_key_pem:
        return None
    import hashlib

    from cryptography.hazmat.primitives import serialization

    try:
        der = serialization.load_pem_public_key(public_key_pem.encode("utf-8")).public_bytes(
            serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
        )
    except ValueError:
        return None
    digest = hashlib.sha256(der).hexdigest().upper()
    return ":".join(digest[i:i + 2] for i in range(0, len(digest), 2))


@router.get("/signing-info")
def get_signing_info(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    """How this institution's documents are signed: the algorithm, the key's state, and its public half (never the private key)."""
    from fastapi import HTTPException

    from app.models.document import Document
    from app.models.institution import Institution

    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")
    signed = db.query(Document).filter(
        Document.institution_id == inst.id, Document.deleted_at.is_(None), Document.signature.isnot(None)
    ).count()
    return success_response(
        data={
            "algorithm": "Ed25519",
            "file_fingerprint_algorithm": "SHA-256",
            "key": {
                "state": inst.signing_key_state or "active",
                "created_at": inst.signing_key_created_at.isoformat() if inst.signing_key_created_at else None,
                "retired_at": inst.signing_key_retired_at.isoformat() if inst.signing_key_retired_at else None,
                "fingerprint": _key_fingerprint(inst.signing_public_key_pem),
                "public_key_pem": inst.signing_public_key_pem,
            },
            "earlier_keys": [_key_fingerprint(pem) for pem in (inst.retired_public_keys or []) if _key_fingerprint(pem)],
            "documents_signed": signed,
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/billing")
def get_billing_summary(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    data = get_institution_billing(db, actor.institution_id)
    return success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )


class SubscribePlanPayload(BaseModel):
    plan_slug: str = Field(..., min_length=2, max_length=40)


@router.post("/billing/subscribe")
def subscribe_to_plan(
    payload: SubscribePlanPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    """Start checkout (card) or immediate waived activation (early access)."""
    data = create_institution_plan_checkout(
        db,
        actor.institution_id,
        payload.plan_slug.strip().lower(),
        actor=actor,
    )
    return success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/billing/confirm")
def confirm_billing_payment(
    request: Request,
    session_id: str = Query(..., min_length=8),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    """Confirm Stripe Checkout after browser return (webhook may also activate)."""
    from app.services.payment_service import fulfill_checkout_by_session_id

    if not session_id.strip():
        from fastapi import HTTPException
        raise HTTPException(status_code=400, detail="Missing session_id")

    fulfilled = fulfill_checkout_by_session_id(db, session_id.strip(), institution_id=actor.institution_id)
    data = get_institution_billing(db, actor.institution_id)
    return success_response(
        data={"status": "confirmed" if fulfilled else "pending", "billing": data},
        request_id=getattr(request.state, "request_id", None),
    )


class SupportMessagePayload(BaseModel):
    subject: str = Field(..., min_length=3, max_length=200)
    body: str = Field(..., min_length=10, max_length=5000)


_SUPPORT_STAFF = require_active_roles(
    UserRole.institution_admin, UserRole.registrar, UserRole.auditor
)


@router.post("/support/messages")
def post_support_message(
    payload: SupportMessagePayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(_SUPPORT_STAFF),
):
    data = create_support_message(
        db,
        institution_id=actor.institution_id,
        sender=actor,
        subject=payload.subject,
        body=payload.body,
    )
    return success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/support/messages")
def get_support_messages(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(_SUPPORT_STAFF),
):
    rows = list_institution_support_messages(db, actor)
    return success_response(
        data={"messages": rows},
        request_id=getattr(request.state, "request_id", None),
    )


@router.patch("/support/messages/{message_id}/replies/read")
def mark_my_support_replies_read(
    message_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(_SUPPORT_STAFF),
):
    data = mark_support_replies_read(db, message_id, actor=actor)
    return success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )


@router.patch("/settings")
def patch_institution_settings(
    payload: InstitutionSettingsUpdate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin)),
):
    inst = update_institution_settings(db=db, actor=actor, payload=payload)
    return success_response(
        data={
            "id": str(inst.id),
            "name": inst.name,
            "code": inst.code,
            "has_students": inst.has_students,
            "has_courses": inst.has_courses,
            "has_grades": inst.has_grades,
            "holder_label": inst.holder_label,
            "default_evidence_type": inst.default_evidence_type,
            "default_qr_position": getattr(inst, "default_qr_position", "bottom_right") or "bottom_right",
            "logo_url": inst.logo_url,
            "website": inst.website,
            "allow_public_pdf": inst.allow_public_pdf,
        },
        request_id=getattr(request.state, "request_id", None),
    )
