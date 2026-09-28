"""
DDVS Phase One Payment Administration Endpoints
Internal admin-only panel for manual MoMo payment confirmation, trial pausing, and invoice generation.
Restricted strictly to UserRole.super_admin.
"""

from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import require_roles, require_active_roles
from app.core.database import get_db
from app.core.responses import success_response
from app.models.enums import UserRole
from app.models.institution import Institution
from app.models.user import User
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log
from app.services.invoice_service import generate_invoice_html
from app.services.trial_service import (
    evaluate_all_institution_trials,
    pause_institution_trial,
    resume_institution_trial,
)

router = APIRouter()


class ManualPaymentConfirmRequest(BaseModel):
    institution_id: UUID
    momo_transaction_reference: str = Field(..., min_length=2, description="MoMo reference or payment note")
    payment_method: str = Field(default="momo_personal", description="e.g. momo_personal, bank_transfer, other")
    notes: str | None = None


class PauseTrialRequest(BaseModel):
    institution_id: UUID


@router.get("/institutions")
def list_admin_institution_payments(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """List all institutions with full billing and trial details for founder overview."""
    institutions = db.query(Institution).order_by(Institution.created_at.desc()).all()

    now = datetime.now(timezone.utc)
    items = []
    for inst in institutions:
        days_remaining = None
        if inst.trial_end_date:
            trial_end = inst.trial_end_date
            if trial_end.tzinfo is None:
                trial_end = trial_end.replace(tzinfo=timezone.utc)
            diff = (trial_end - now).days
            days_remaining = max(0, diff)

        items.append({
            "id": str(inst.id),
            "name": inst.name,
            "code": inst.code,
            "official_email": inst.official_email,
            "status": inst.status.value if getattr(inst, "status", None) else "approved",
            "billing_status": getattr(inst, "billing_status", "trial"),
            "paid_status": getattr(inst, "paid_status", "unpaid"),
            "selected_tier": getattr(inst, "selected_tier", "starter"),
            "trial_start_date": inst.trial_start_date.isoformat() if getattr(inst, "trial_start_date", None) else None,
            "trial_end_date": inst.trial_end_date.isoformat() if getattr(inst, "trial_end_date", None) else None,
            "days_remaining": days_remaining,
            "trial_doc_quota": getattr(inst, "trial_doc_quota", 150),
            "docs_issued_count": getattr(inst, "docs_issued_count", 0),
            "payment_method": getattr(inst, "payment_method", None),
            "momo_transaction_reference": getattr(inst, "momo_transaction_reference", None),
            "payment_claim_reference": getattr(inst, "payment_claim_reference", None),
            "payment_claim_payer_name": getattr(inst, "payment_claim_payer_name", None),
            "payment_claim_note": getattr(inst, "payment_claim_note", None),
            "payment_claim_submitted_at": inst.payment_claim_submitted_at.isoformat() if getattr(inst, "payment_claim_submitted_at", None) else None,
            "payment_confirmed_at": inst.payment_confirmed_at.isoformat() if getattr(inst, "payment_confirmed_at", None) else None,
            "payment_rejection_reason": getattr(inst, "payment_rejection_reason", None),
            "last_payment_date": inst.last_payment_date.isoformat() if getattr(inst, "last_payment_date", None) else None,
            "trial_paused": getattr(inst, "trial_paused", False),
            "created_at": inst.created_at.isoformat(),
        })

    return success_response(
        data={"items": items, "total": len(items)},
        request_id=getattr(request.state, "request_id", None),
    )


class RejectPaymentClaimRequest(BaseModel):
    institution_id: UUID
    rejection_reason: str = Field(..., min_length=2, description="Reason for claim rejection")


@router.post("/confirm")
def mark_institution_payment_paid(
    body: ManualPaymentConfirmRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Manually mark an institution payment as confirmed using a MoMo reference ID or alternative note."""
    from app.services.billing_service import ensure_institution_subscription, get_plan_by_slug, seed_subscription_plans
    from app.models.enums import SubscriptionStatus

    inst = db.query(Institution).filter(Institution.id == body.institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    old_paid_status = getattr(inst, "paid_status", "unpaid")
    old_billing_status = getattr(inst, "billing_status", "trial")
    now = datetime.now(timezone.utc)

    # --- System A: institution row flags ---
    inst.paid_status = "paid"
    inst.billing_status = "active_paid"
    inst.last_payment_date = now
    inst.payment_confirmed_at = now
    inst.payment_confirmed_by_id = actor.id if actor else None
    inst.payment_method = body.payment_method
    inst.momo_transaction_reference = body.momo_transaction_reference.strip()

    # --- System B: subscription record — sync to the selected tier ---
    # selected_tier on the institution row is set when the institution submits
    # a payment claim (e.g. "starter", "growth", "institutional").
    # Fall back to "starter" if it was never set.
    plan_slug = (getattr(inst, "selected_tier", None) or "starter").strip().lower()
    seed_subscription_plans(db)
    try:
        plan = get_plan_by_slug(db, plan_slug)
    except Exception:
        plan = get_plan_by_slug(db, "starter")

    sub = ensure_institution_subscription(db, inst.id)
    sub.plan_id = plan.id
    sub.is_comped = True          # admin-granted: no charge collected yet
    sub.comp_reason = f"Payment confirmed by admin ({body.payment_method}): {body.momo_transaction_reference.strip()}"
    sub.current_period_start = now.replace(tzinfo=None)
    sub.current_period_end = None  # no expiry for admin-confirmed grants
    sub.status = SubscriptionStatus.active

    write_audit_log(
        db,
        action="payment_mark_paid",
        target_type="Institution",
        target_id=str(inst.id),
        actor_user_id=actor.id if actor else None,
        actor_role=actor.role.value if actor and getattr(actor, "role", None) else None,
        metadata={
            "old_paid_status": old_paid_status,
            "new_paid_status": "paid",
            "old_billing_status": old_billing_status,
            "new_billing_status": "active_paid",
            "plan_slug": plan.slug,
            "payment_method": body.payment_method,
            "momo_transaction_reference": body.momo_transaction_reference.strip(),
            "notes": body.notes,
        },
    )
    db.commit()
    db.refresh(inst)

    return success_response(
        data={
            "status": "success",
            "institution_id": str(inst.id),
            "billing_status": inst.billing_status,
            "paid_status": inst.paid_status,
            "plan_slug": plan.slug,
            "momo_transaction_reference": inst.momo_transaction_reference,
            "last_payment_date": inst.last_payment_date.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/reject")
def reject_institution_payment_claim(
    body: RejectPaymentClaimRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Reject an institution's self-reported payment claim and provide a rejection note."""
    from app.services.trial_service import reject_payment_claim
    inst = reject_payment_claim(db, str(body.institution_id), body.rejection_reason, actor)
    return success_response(
        data={
            "institution_id": str(inst.id),
            "paid_status": inst.paid_status,
            "payment_rejection_reason": inst.payment_rejection_reason,
        },
        request_id=getattr(request.state, "request_id", None),
    )



@router.post("/pause-trial")
def pause_trial(
    body: PauseTrialRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Pause institution trial clock while awaiting internal government approval."""
    inst = pause_institution_trial(db, actor, str(body.institution_id))
    return success_response(
        data={
            "institution_id": str(inst.id),
            "billing_status": inst.billing_status,
            "trial_paused": inst.trial_paused,
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/resume-trial")
def resume_trial(
    body: PauseTrialRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Resume institution trial clock."""
    inst = resume_institution_trial(db, actor, str(body.institution_id))
    return success_response(
        data={
            "institution_id": str(inst.id),
            "billing_status": inst.billing_status,
            "trial_paused": inst.trial_paused,
        },
        request_id=getattr(request.state, "request_id", None),
    )


class ExtendTrialPayload(BaseModel):
    institution_id: UUID
    extra_days: int = Field(gt=0, le=365)
    reason: str


@router.post("/extend-trial")
def extend_trial(
    body: ExtendTrialPayload,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Discretionary extension of institution free trial by N extra days."""
    from app.services.admin_service import extend_trial_days
    inst = extend_trial_days(db, body.institution_id, actor, body.extra_days, body.reason)
    return success_response(
        data={
            "institution_id": str(inst.id),
            "billing_status": inst.billing_status,
            "trial_end_date": inst.trial_end_date.isoformat() if inst.trial_end_date else None,
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/evaluate-trials")
def trigger_trial_evaluations(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.super_admin)),
):
    """Trigger background check for 80% quota, 30/60 day flags, and dual-condition expiry."""
    res = evaluate_all_institution_trials(db)
    return success_response(data=res, request_id=getattr(request.state, "request_id", None))


@router.get("/institutions/{institution_id}/invoice", response_class=HTMLResponse)
def view_institution_invoice(
    institution_id: UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_active_roles(UserRole.super_admin, UserRole.institution_admin)),
):
    """Render HTML invoice with centralized placeholders for viewing or printing."""
    query = db.query(Institution).filter(Institution.id == institution_id)
    if actor.role != UserRole.super_admin:
        query = query.filter(Institution.id == actor.institution_id)
    inst = query.first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    html_content = generate_invoice_html(inst)
    return HTMLResponse(content=html_content)
