from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.core.config import settings
from app.models.billing import BillingRecord, InstitutionSubscription, SubscriptionPlan
from app.models.document import Document
from app.models.enums import BillingRecordStatus, SubscriptionStatus
from app.models.institution import Institution
from app.models.user import User


DEFAULT_PLANS = [
    {
        "slug": "free",
        "name": "Free (Early Access)",
        "description": "Full platform access at no cost during the DDVS pilot and early access period.",
        "price_monthly_cents": 0,
        "document_limit_monthly": None,
        "user_limit": None,
        "is_active": True,
        "is_selectable": True,
        "sort_order": 0,
    },
    {
        "slug": "standard",
        "name": "Standard",
        "description": "For growing institutions — pricing will apply when billing goes live.",
        "price_monthly_cents": 5_000_000,
        "document_limit_monthly": 500,
        "user_limit": 25,
        "is_active": True,
        "is_selectable": False,
        "sort_order": 1,
    },
    {
        "slug": "enterprise",
        "name": "Enterprise",
        "description": "Custom limits and support for large institutions.",
        "price_monthly_cents": 0,
        "document_limit_monthly": None,
        "user_limit": None,
        "is_active": True,
        "is_selectable": False,
        "sort_order": 2,
    },
]


def seed_subscription_plans(db: Session) -> None:
    for spec in DEFAULT_PLANS:
        row = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == spec["slug"]).first()
        if row:
            continue
        db.add(SubscriptionPlan(**spec))
    db.commit()


def get_plan_by_slug(db: Session, slug: str) -> SubscriptionPlan:
    row = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == slug).first()
    if not row:
        seed_subscription_plans(db)
        row = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == slug).first()
    if not row:
        raise HTTPException(status_code=500, detail="Default subscription plan not configured")
    return row


def ensure_institution_subscription(db: Session, institution_id: UUID) -> InstitutionSubscription:
    existing = (
        db.query(InstitutionSubscription)
        .options(joinedload(InstitutionSubscription.plan))
        .filter(InstitutionSubscription.institution_id == institution_id)
        .first()
    )
    if existing:
        return existing

    free_plan = get_plan_by_slug(db, "free")
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    sub = InstitutionSubscription(
        institution_id=institution_id,
        plan_id=free_plan.id,
        status=SubscriptionStatus.active,
        is_comped=True,
        comp_reason="Early access — no charges during pilot",
        started_at=now,
        current_period_start=now,
    )
    db.add(sub)
    db.flush()
    return sub


def _month_start() -> datetime:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _usage_counts(db: Session, institution_id: UUID) -> dict:
    month_start = _month_start()
    documents_this_month = (
        db.query(func.count(Document.id))
        .filter(Document.institution_id == institution_id, Document.created_at >= month_start)
        .scalar()
        or 0
    )
    documents_total = (
        db.query(func.count(Document.id)).filter(Document.institution_id == institution_id).scalar() or 0
    )
    users_total = (
        db.query(func.count(User.id)).filter(User.institution_id == institution_id).scalar() or 0
    )
    return {
        "documents_this_month": documents_this_month,
        "documents_total": documents_total,
        "users_total": users_total,
    }


def _plan_to_dict(plan: SubscriptionPlan) -> dict:
    return {
        "slug": plan.slug,
        "name": plan.name,
        "description": plan.description,
        "price_monthly_cents": plan.price_monthly_cents,
        "currency": plan.currency,
        "document_limit_monthly": plan.document_limit_monthly,
        "user_limit": plan.user_limit,
        "is_selectable": plan.is_selectable,
    }


def _effective_price_cents(plan: SubscriptionPlan, is_comped: bool) -> int:
    if is_comped or not settings.BILLING_CHARGES_ENABLED:
        return 0
    return plan.price_monthly_cents


def get_institution_billing(db: Session, institution_id: UUID) -> dict:
    sub = ensure_institution_subscription(db, institution_id)
    db.refresh(sub)
    sub = (
        db.query(InstitutionSubscription)
        .options(joinedload(InstitutionSubscription.plan))
        .filter(InstitutionSubscription.institution_id == institution_id)
        .first()
    )
    if not sub or not sub.plan:
        raise HTTPException(status_code=404, detail="Subscription not found")

    usage = _usage_counts(db, institution_id)
    plan = sub.plan
    effective_cents = _effective_price_cents(plan, sub.is_comped)

    records = (
        db.query(BillingRecord)
        .filter(BillingRecord.institution_id == institution_id)
        .order_by(BillingRecord.created_at.desc())
        .limit(12)
        .all()
    )

    return {
        "billing_enabled": settings.BILLING_CHARGES_ENABLED,
        "charges_apply": settings.BILLING_CHARGES_ENABLED and not sub.is_comped,
        "subscription": {
            "status": sub.status.value,
            "is_comped": sub.is_comped,
            "comp_reason": sub.comp_reason,
            "started_at": sub.started_at.isoformat() if sub.started_at else None,
            "current_period_start": sub.current_period_start.isoformat() if sub.current_period_start else None,
            "current_period_end": sub.current_period_end.isoformat() if sub.current_period_end else None,
        },
        "plan": _plan_to_dict(plan),
        "effective_price_monthly_cents": effective_cents,
        "display_message": (
            "Your institution is on complimentary early access. No payment is required."
            if effective_cents == 0
            else "Billing is active for your institution."
        ),
        "usage": usage,
        "available_plans": [
            _plan_to_dict(p)
            for p in db.query(SubscriptionPlan)
            .filter(SubscriptionPlan.is_active.is_(True))
            .order_by(SubscriptionPlan.sort_order.asc())
            .all()
        ],
        "billing_history": [
            {
                "id": str(r.id),
                "amount_cents": r.amount_cents,
                "currency": r.currency,
                "status": r.status.value,
                "description": r.description,
                "created_at": r.created_at.isoformat(),
            }
            for r in records
        ],
    }


def list_admin_billing(db: Session) -> dict:
    seed_subscription_plans(db)
    plans = db.query(SubscriptionPlan).order_by(SubscriptionPlan.sort_order.asc()).all()
    institutions = db.query(Institution).order_by(Institution.name.asc()).all()

    for inst in institutions:
        ensure_institution_subscription(db, inst.id)
    db.commit()

    rows = []
    for inst in institutions:
        sub = ensure_institution_subscription(db, inst.id)
        db.refresh(sub)
        sub = (
            db.query(InstitutionSubscription)
            .options(joinedload(InstitutionSubscription.plan))
            .filter(InstitutionSubscription.institution_id == inst.id)
            .first()
        )
        usage = _usage_counts(db, inst.id)
        plan = sub.plan if sub else get_plan_by_slug(db, "free")
        effective = _effective_price_cents(plan, sub.is_comped if sub else True)
        rows.append(
            {
                "institution_id": str(inst.id),
                "institution_name": inst.name,
                "institution_code": inst.code,
                "institution_status": inst.status.value,
                "plan_slug": plan.slug,
                "plan_name": plan.name,
                "effective_price_monthly_cents": effective,
                "is_comped": sub.is_comped if sub else True,
                "subscription_status": sub.status.value if sub else "active",
                "usage": usage,
            }
        )

    return {
        "billing_enabled": settings.BILLING_CHARGES_ENABLED,
        "global_message": (
            "All institutions are on free early access. Set BILLING_CHARGES_ENABLED=true when ready to charge."
            if not settings.BILLING_CHARGES_ENABLED
            else "Billing charges are enabled for non-comped institutions."
        ),
        "plans": [_plan_to_dict(p) for p in plans],
        "institutions": rows,
    }


def admin_assign_plan(
    db: Session,
    institution_id: UUID,
    plan_slug: str,
    *,
    is_comped: bool | None = None,
    comp_reason: str | None = None,
    actor: User,
) -> dict:
    from app.services.audit import write_audit_log

    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == plan_slug).first()
    if not plan or not plan.is_active:
        raise HTTPException(status_code=400, detail="Invalid subscription plan")

    sub = ensure_institution_subscription(db, institution_id)
    sub.plan_id = plan.id
    if is_comped is not None:
        sub.is_comped = is_comped
    if comp_reason is not None:
        sub.comp_reason = comp_reason.strip() or None
    sub.status = SubscriptionStatus.active

    write_audit_log(
        db,
        action="billing.plan_assigned",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"plan_slug": plan_slug, "is_comped": sub.is_comped},
    )
    db.commit()
    return get_institution_billing(db, institution_id)
