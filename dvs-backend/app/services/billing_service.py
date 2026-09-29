from __future__ import annotations

from datetime import datetime, timedelta, timezone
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


def _feat(*labels: str) -> list[dict]:
    return [{"key": f"f{i}", "label": label, "included": True} for i, label in enumerate(labels)]


# Catalog list prices. Effective charge is $0 while early access / charges off.
DEFAULT_PLANS = [
    {
        "slug": "free",
        "name": "Free",
        "description": "Early access for every institution. The platform is free right now.",
        "price_monthly_cents": 0,
        "price_annual_rwf": 0,
        "overage_per_doc_rwf": 0,
        "currency": "RWF",
        "document_limit_monthly": 150,
        "user_limit": 5,
        "features": _feat(
            "Up to 150 documents (Trial)",
            "Up to 5 team users",
            "Public QR verification",
            "Stamped PDF + digital signature",
            "Email support",
        ),
        "badge": "Current early access",
        "cta_label": "Included free",
        "billing_interval": "month",
        "period_days": 30,
        "trial_days": 0,
        "is_public": True,
        "is_active": True,
        "is_selectable": True,
        "sort_order": 0,
    },
    {
        "slug": "starter",
        "name": "Starter",
        "description": "Ideal for small institutes or specialized departments.",
        "price_monthly_cents": 0,  # Legacy field
        "price_annual_rwf": 150000,
        "overage_per_doc_rwf": 80,
        "currency": "RWF",
        "document_limit_monthly": 100,
        "user_limit": 10,
        "features": _feat(
            "100 docs/mo · 1,200 docs/yr",
            "Up to 10 team users",
            "Public QR verification",
            "Stamped PDF + digital signature",
            "Maker-checker approvals",
            "Email support",
        ),
        "badge": None,
        "cta_label": "Choose Starter",
        "billing_interval": "year",
        "period_days": 365,
        "trial_days": 0,
        "is_public": True,
        "is_active": True,
        "is_selectable": True,
        "sort_order": 1,
    },
    {
        "slug": "growth",
        "name": "Growth",
        "description": "Designed for mid-sized colleges and technical institutes.",
        "price_monthly_cents": 0,  # Legacy field
        "price_annual_rwf": 500000,
        "overage_per_doc_rwf": 65,
        "currency": "RWF",
        "document_limit_monthly": 500,
        "user_limit": 25,
        "features": _feat(
            "Up to 6,000 documents / year",
            "Up to 25 team users",
            "Bulk CSV + PDF registration",
            "Template-based document generation",
            "Verification analytics",
            "Maker-checker approvals",
            "Priority email support",
        ),
        "badge": "Most popular",
        "cta_label": "Choose Growth",
        "billing_interval": "year",
        "period_days": 365,
        "trial_days": 0,
        "is_public": True,
        "is_active": True,
        "is_selectable": True,
        "sort_order": 2,
    },
    {
        "slug": "institutional",
        "name": "Institutional",
        "description": "Full national-scale university or TVET capacity.",
        "price_monthly_cents": 0,  # Legacy field
        "price_annual_rwf": 2250000,
        "overage_per_doc_rwf": 55,
        "currency": "RWF",
        "document_limit_monthly": 3000,
        "user_limit": 100,
        "features": _feat(
            "Up to 36,000 documents / year",
            "Up to 100 team users",
            "Bulk CSV + PDF registration",
            "Template-based document generation",
            "Verification analytics",
            "Dispute workflow",
            "Priority support",
        ),
        "badge": None,
        "cta_label": "Choose Institutional",
        "billing_interval": "year",
        "period_days": 365,
        "trial_days": 0,
        "is_public": True,
        "is_active": True,
        "is_selectable": True,
        "sort_order": 3,
    },
]

_PLAN_UPSERT_FIELDS = (
    "name",
    "description",
    "price_monthly_cents",
    "price_annual_rwf",
    "overage_per_doc_rwf",
    "currency",
    "document_limit_monthly",
    "user_limit",
    "features",
    "badge",
    "cta_label",
    "billing_interval",
    "period_days",
    "trial_days",
    "is_public",
    "is_active",
    "is_selectable",
    "sort_order",
)


def seed_subscription_plans(db: Session) -> None:
    """Insert default catalog plans by slug if they do not yet exist.

    Q19 fix: This function is INSERT-ONLY.  Existing rows are NEVER updated
    here — operator-adjusted prices, limits, or flags must survive restarts
    and public pricing requests without being silently overwritten.

    To update a plan price deliberately, use the admin endpoint or a
    targeted migration; never rely on startup seeding for that purpose.
    """
    for spec in DEFAULT_PLANS:
        exists = db.query(SubscriptionPlan.id).filter(SubscriptionPlan.slug == spec["slug"]).scalar()
        if not exists:
            db.add(SubscriptionPlan(**spec))

    # Deactivate legacy slugs from early billing seed — but do NOT delete
    # or migrate their subscriptions here; that requires an explicit migration.
    legacy_slugs = ["standard", "professional", "business", "enterprise"]
    legacy = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug.in_(legacy_slugs)).all()
    for leg in legacy:
        if leg.is_active or leg.is_public:
            leg.is_active = False
            leg.is_public = False
            leg.is_selectable = False

    db.commit()


def get_plan_by_slug(db: Session, slug: str) -> SubscriptionPlan:
    row = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == slug).first()
    if not row:
        raise HTTPException(status_code=500, detail="Default subscription plan not configured. Run seed_subscription_plans() at startup.")
    return row



def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _compute_period_end(start: datetime, plan: SubscriptionPlan, *, is_comped: bool) -> datetime | None:
    """
    Complimentary / charges-off: no expiry (null).
    Paid future mode: start + plan.period_days.
    """
    if is_comped or not settings.BILLING_CHARGES_ENABLED:
        return None
    days = max(1, int(plan.period_days or 30))
    return start + timedelta(days=days)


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
    now = _now()
    sub = InstitutionSubscription(
        institution_id=institution_id,
        plan_id=free_plan.id,
        status=SubscriptionStatus.active,
        is_comped=True,
        comp_reason="Early access — DDVS is free for institutions right now",
        started_at=now,
        current_period_start=now,
        current_period_end=None,  # no expiry while complimentary
    )
    db.add(sub)
    db.flush()
    return sub


def evaluate_subscription_period(db: Session, sub: InstitutionSubscription) -> InstitutionSubscription:
    """
    When paid billing is live: if period ended, mark past_due.
    While complimentary or charges disabled: keep active and clear forced expiry.
    Comped grants with a comp_end_date are expired automatically when that date passes.
    """
    # Expire comped grants that have a comp_end_date in the past
    comp_end = getattr(sub, "comp_end_date", None)
    if sub.is_comped and comp_end is not None and _now() >= comp_end:
        free_plan = get_plan_by_slug(db, "free")
        sub.plan_id = free_plan.id
        sub.is_comped = False
        sub.comp_reason = "Comp grant expired automatically"
        sub.comp_end_date = None
        sub.current_period_end = None
        sub.status = SubscriptionStatus.active
        return sub

    if sub.is_comped or not settings.BILLING_CHARGES_ENABLED:
        if sub.current_period_end is not None and sub.is_comped:
            sub.current_period_end = None
        if sub.status == SubscriptionStatus.past_due and sub.is_comped:
            sub.status = SubscriptionStatus.active
        return sub

    if sub.current_period_end is None and sub.plan:
        sub.current_period_end = _compute_period_end(
            sub.current_period_start or _now(), sub.plan, is_comped=False
        )

    if (
        sub.current_period_end
        and _now() >= sub.current_period_end
        and sub.status == SubscriptionStatus.active
    ):
        sub.status = SubscriptionStatus.past_due
    return sub


def renew_subscription_period(db: Session, sub: InstitutionSubscription) -> InstitutionSubscription:
    """Start a new paid period (for future payment success handlers)."""
    plan = sub.plan or get_plan_by_slug(db, "free")
    now = _now()
    sub.current_period_start = now
    sub.current_period_end = _compute_period_end(now, plan, is_comped=sub.is_comped)
    sub.status = SubscriptionStatus.active
    return sub


def _month_start() -> datetime:
    now = _now()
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


def assert_can_issue_document(db: Session, institution_id: UUID) -> None:
    """Block document creation when billing charges apply and the plan is over quota or past due."""
    if not settings.BILLING_CHARGES_ENABLED:
        return

    sub = ensure_institution_subscription(db, institution_id)
    evaluate_subscription_period(db, sub)

    if sub.is_comped:
        return

    if sub.status == SubscriptionStatus.past_due:
        raise HTTPException(
            status_code=402,
            detail="Your subscription is past due. Update billing before issuing more documents.",
        )

    plan = sub.plan
    if plan is None:
        return

    usage = _usage_counts(db, institution_id)
    doc_limit = plan.document_limit_monthly
    if doc_limit is not None and usage["documents_this_month"] >= doc_limit:
        raise HTTPException(
            status_code=402,
            detail=(
                f"Monthly document limit reached ({doc_limit}). "
                "Upgrade your plan or wait until next month."
            ),
        )


def _days_remaining(period_end: datetime | None) -> int | None:
    if period_end is None:
        return None
    delta = period_end - _now()
    return max(0, delta.days)


def _effective_price_rwf(plan: SubscriptionPlan, is_comped: bool) -> int:
    """Return the effective RWF annual price (0 if comped or billing off)."""
    if is_comped or not settings.BILLING_CHARGES_ENABLED:
        return 0
    return plan.price_annual_rwf


def _effective_price_cents(plan: SubscriptionPlan, is_comped: bool) -> int:
    """Legacy USD-cents field — kept for compatibility; always 0 for RWF plans."""
    if is_comped or not settings.BILLING_CHARGES_ENABLED:
        return 0
    return plan.price_monthly_cents


def _plan_to_dict(plan: SubscriptionPlan, *, is_comped: bool = True) -> dict:
    effective_rwf = _effective_price_rwf(plan, is_comped)
    # Monthly RWF = annual / 10  (annual = 10 months paid, 2 months free)
    price_annual_rwf = plan.price_annual_rwf or 0
    price_monthly_rwf = plan.price_annual_rwf // 10 if plan.price_annual_rwf else 0
    effective_monthly_rwf = effective_rwf // 10 if effective_rwf else 0
    features = plan.features if isinstance(plan.features, list) else []
    return {
        "slug": plan.slug,
        "name": plan.name,
        "description": plan.description,
        "badge": plan.badge,
        "features": features,
        "cta_label": plan.cta_label,
        "billing_interval": plan.billing_interval,
        "period_days": plan.period_days,
        "trial_days": plan.trial_days,
        # Legacy cents fields (always 0 for RWF plans)
        "price_monthly_cents": plan.price_monthly_cents,
        "list_price_monthly_cents": plan.price_monthly_cents,
        "effective_price_monthly_cents": _effective_price_cents(plan, is_comped),
        # RWF pricing (the real prices)
        "price_annual_rwf": price_annual_rwf,
        "price_monthly_rwf": price_monthly_rwf,
        "effective_annual_rwf": effective_rwf,
        "effective_monthly_rwf": effective_monthly_rwf,
        "overage_per_doc_rwf": plan.overage_per_doc_rwf or 0,
        "currency": plan.currency,
        "document_limit_monthly": plan.document_limit_monthly,
        "user_limit": plan.user_limit,
        "is_selectable": plan.is_selectable,
        "is_public": plan.is_public,
    }


def get_institution_billing(db: Session, institution_id: UUID) -> dict:
    seed_subscription_plans(db)
    sub = ensure_institution_subscription(db, institution_id)
    evaluate_subscription_period(db, sub)
    db.commit()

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
    free_now = effective_cents == 0 and _effective_price_rwf(plan, sub.is_comped) == 0

    records = (
        db.query(BillingRecord)
        .filter(BillingRecord.institution_id == institution_id)
        .order_by(BillingRecord.created_at.desc())
        .limit(12)
        .all()
    )

    available = (
        db.query(SubscriptionPlan)
        .filter(SubscriptionPlan.is_active.is_(True), SubscriptionPlan.is_public.is_(True))
        .order_by(SubscriptionPlan.sort_order.asc())
        .all()
    )

    from app.services.payment_service import payment_public_config

    payment_cfg = payment_public_config()
    
    inst = db.query(Institution).filter(Institution.id == institution_id).first()

    # --- Cross-system consistency check ---
    # System A (institution row): billing_status / paid_status / selected_tier
    # System B (subscription record): plan_id / is_comped / status
    # If System A says active_paid but System B still points at the free plan,
    # heal System B now so both systems agree after this read.
    inst_billing_status = getattr(inst, "billing_status", "trial") if inst else "trial"
    inst_selected_tier = (getattr(inst, "selected_tier", None) or "").strip().lower()
    if (
        inst_billing_status == "active_paid"
        and plan.slug == "free"
        and inst_selected_tier
        and inst_selected_tier != "free"
    ):
        # Heal: update subscription to match the confirmed tier
        try:
            target_plan = db.query(SubscriptionPlan).filter(
                SubscriptionPlan.slug == inst_selected_tier,
                SubscriptionPlan.is_active.is_(True),
            ).first()
            if target_plan:
                from app.models.enums import SubscriptionStatus as _SS
                sub.plan_id = target_plan.id
                sub.is_comped = True
                sub.comp_reason = sub.comp_reason or "Healed: payment confirmed via admin panel"
                sub.status = _SS.active
                sub.current_period_end = None
                db.commit()
                # Re-read plan after heal
                sub = (
                    db.query(InstitutionSubscription)
                    .options(joinedload(InstitutionSubscription.plan))
                    .filter(InstitutionSubscription.institution_id == institution_id)
                    .first()
                )
                plan = sub.plan
        except Exception:
            pass  # heal is best-effort; display logic below handles remaining mismatch

    # Determine the real display state regardless of whether charges are enabled.
    # is_comped=True + plan=free  → still on trial/free
    # is_comped=True + plan!=free → admin granted a paid plan as complimentary
    # is_comped=False + plan!=free → paid plan (charges apply when enabled)
    on_free_plan = plan.slug == "free"
    # Also treat as paid if System A says active_paid, even if plan slug is still free
    is_paid_plan = not on_free_plan or inst_billing_status == "active_paid"
    is_comped_paid = sub.is_comped and is_paid_plan

    if is_comped_paid:
        display_message = (
            f"Your institution has been granted the {plan.name} plan by the administrator. "
            "All features are active at no charge."
        )
    elif is_paid_plan and not sub.is_comped:
        display_message = f"Your institution is on the {plan.name} plan. Billing is active."
    else:
        display_message = (
            "Your institution is on a free trial: up to 150 documents or 90 days, whichever comes first. "
            "When either limit is reached, you will need to choose a paid plan to continue issuing documents. "
            "Verification of already-issued documents is always free."
        )

    return {
        "billing_enabled": settings.BILLING_CHARGES_ENABLED,
        "charges_apply": settings.BILLING_CHARGES_ENABLED and not sub.is_comped,
        "is_free_now": free_now,
        "is_on_paid_plan": is_paid_plan,
        "is_comped_paid": is_comped_paid,
        "institution": {
            "name": inst.name if inst else "Unknown",
            "code": inst.code if inst else "UNK",
        },
        **payment_cfg,
        "subscription": {
            "status": sub.status.value,
            "is_comped": sub.is_comped,
            "comp_reason": sub.comp_reason,
            "started_at": sub.started_at.isoformat() if sub.started_at else None,
            "current_period_start": sub.current_period_start.isoformat() if sub.current_period_start else None,
            "current_period_end": sub.current_period_end.isoformat() if sub.current_period_end else None,
            "days_remaining": _days_remaining(sub.current_period_end),
            "expires": sub.current_period_end is not None,
        },
        "plan": _plan_to_dict(plan, is_comped=sub.is_comped),
        "effective_price_monthly_cents": effective_cents,
        "display_message": display_message,
        "usage": usage,
        "available_plans": [_plan_to_dict(p, is_comped=True) for p in available],
        "billing_history": [
            {
                "id": str(r.id),
                "amount_cents": r.amount_cents,
                "currency": r.currency,
                "status": r.status.value,
                "description": r.description,
                "payment_provider": getattr(r, "payment_provider", None),
                "provider_reference": getattr(r, "provider_reference", None),
                "created_at": r.created_at.isoformat(),
            }
            for r in records
        ],
    }


def _validate_paid_plan_slug(db: Session, plan_slug: str) -> SubscriptionPlan:
    slug = plan_slug.strip().lower()
    if slug == "free":
        raise HTTPException(status_code=400, detail="You are already on or can use the free plan")
    if slug == "enterprise":
        raise HTTPException(
            status_code=400,
            detail="Enterprise plans require contacting DDVS support. Use 'Want to talk to admin?' in your dashboard.",
        )
    plan = (
        db.query(SubscriptionPlan)
        .filter(SubscriptionPlan.slug == slug, SubscriptionPlan.is_active.is_(True))
        .first()
    )
    if not plan:
        raise HTTPException(status_code=400, detail="Invalid subscription plan")
    return plan


def activate_institution_plan_after_payment(
    db: Session,
    *,
    institution_id: UUID,
    plan: SubscriptionPlan,
    billing_record: BillingRecord,
    payment_provider: str,
    provider_reference: str,
    stripe_customer_id: str | None = None,
    actor: User | None = None,
) -> None:
    """Shared activation after card payment or waived early-access subscribe."""
    from app.services.audit import write_audit_log

    sub = ensure_institution_subscription(db, institution_id)
    now = _now()

    sub.plan_id = plan.id
    sub.is_comped = False
    sub.comp_reason = None
    sub.current_period_start = now
    sub.current_period_end = _compute_period_end(now, plan, is_comped=False)
    sub.status = SubscriptionStatus.active
    if stripe_customer_id:
        sub.payment_customer_id = str(stripe_customer_id)

    billing_record.status = BillingRecordStatus.paid
    billing_record.payment_provider = payment_provider
    billing_record.provider_reference = provider_reference
    billing_record.period_start = now
    billing_record.period_end = sub.current_period_end
    billing_record.description = f"{plan.name} plan — {plan.period_days} days ({payment_provider})"

    write_audit_log(
        db,
        action="billing.plan_activated",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id if actor else None,
        actor_role=actor.role.value if actor else "system",
        metadata={
            "plan_slug": plan.slug,
            "amount_cents": billing_record.amount_cents,
            "payment_provider": payment_provider,
            "provider_reference": provider_reference,
        },
    )
    db.commit()


def create_institution_plan_checkout(
    db: Session,
    institution_id: UUID,
    plan_slug: str,
    *,
    actor: User,
) -> dict:
    """
    Start plan purchase: Stripe Checkout when card payments are live,
    otherwise immediate waived activation (early access preview).
    """
    from app.services.payment_service import card_payments_configured, create_card_checkout, payment_public_config

    plan = _validate_paid_plan_slug(db, plan_slug)
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    if card_payments_configured() and plan.price_monthly_cents > 0:
        checkout = create_card_checkout(
            db,
            institution_id=institution_id,
            plan=plan,
            institution=inst,
            actor=actor,
        )
        return {**checkout, **payment_public_config()}

    if settings.BILLING_CHARGES_ENABLED and (
        plan.price_monthly_cents > 0 or (plan.price_annual_rwf or 0) > 0
    ):
        cfg = payment_public_config()
        return {
            "mode": "manual",
            "billing": get_institution_billing(db, institution_id),
            "message": cfg.get("manual_payment_instructions") or "",
            **cfg,
        }

    billing = institution_subscribe_to_plan(db, institution_id, plan.slug, actor=actor)
    return {
        "mode": "waived",
        "billing": billing,
        **payment_public_config(),
    }


def record_manual_institution_payment(
    db: Session,
    institution_id: UUID,
    plan_slug: str,
    payment_method: str,
    provider_reference: str,
    *,
    actor: User,
    notes: str | None = None,
    amount_cents: int | None = None,
) -> dict:
    """Record cash, bank transfer, or mobile-money payment and activate the plan."""
    if not settings.BILLING_CHARGES_ENABLED:
        raise HTTPException(status_code=400, detail="Billing charges are not enabled")

    method = payment_method.strip().lower()
    if method not in {"cash", "bank_transfer", "mobile_money"}:
        raise HTTPException(status_code=400, detail="Invalid payment method")

    reference = provider_reference.strip()
    if len(reference) < 3:
        raise HTTPException(status_code=400, detail="Payment reference is required (min 3 characters)")

    plan = _validate_paid_plan_slug(db, plan_slug)
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    now = _now()
    period_end = _compute_period_end(now, plan, is_comped=False)
    amount = amount_cents if amount_cents is not None else plan.price_monthly_cents

    record = BillingRecord(
        institution_id=institution_id,
        plan_id=plan.id,
        amount_cents=amount,
        currency=plan.currency,
        status=BillingRecordStatus.pending,
        description=f"{plan.name} plan — {method.replace('_', ' ')}",
        period_start=now,
        period_end=period_end,
        payment_provider=method,
    )
    db.add(record)
    db.flush()

    activate_institution_plan_after_payment(
        db,
        institution_id=institution_id,
        plan=plan,
        billing_record=record,
        payment_provider=method,
        provider_reference=reference,
        actor=actor,
    )

    if notes:
        sub = ensure_institution_subscription(db, institution_id)
        note_line = f"[{now.isoformat()}] {method} ref {reference}: {notes.strip()}"
        sub.notes = f"{sub.notes}\n{note_line}".strip() if sub.notes else note_line
        db.commit()

    return get_institution_billing(db, institution_id)


def list_admin_billing(db: Session) -> dict:
    seed_subscription_plans(db)
    plans = (
        db.query(SubscriptionPlan)
        .filter(SubscriptionPlan.is_active.is_(True))
        .order_by(SubscriptionPlan.sort_order.asc())
        .all()
    )
    institutions = db.query(Institution).order_by(Institution.name.asc()).all()

    for inst in institutions:
        ensure_institution_subscription(db, inst.id)
    db.commit()

    rows = []
    for inst in institutions:
        sub = (
            db.query(InstitutionSubscription)
            .options(joinedload(InstitutionSubscription.plan))
            .filter(InstitutionSubscription.institution_id == inst.id)
            .first()
        )
        if not sub:
            sub = ensure_institution_subscription(db, inst.id)
            db.refresh(sub)
            sub = (
                db.query(InstitutionSubscription)
                .options(joinedload(InstitutionSubscription.plan))
                .filter(InstitutionSubscription.institution_id == inst.id)
                .first()
            )
        evaluate_subscription_period(db, sub)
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
                "list_price_monthly_cents": plan.price_monthly_cents,
                "currency": plan.currency,
                "effective_price_monthly_cents": effective,
                "is_comped": sub.is_comped if sub else True,
                "comp_reason": sub.comp_reason if sub else None,
                "subscription_status": sub.status.value if sub else "active",
                "period_start": sub.current_period_start.isoformat() if sub and sub.current_period_start else None,
                "period_end": sub.current_period_end.isoformat() if sub and sub.current_period_end else None,
                "days_remaining": _days_remaining(sub.current_period_end) if sub else None,
                "usage": usage,
            }
        )
    db.commit()

    return {
        "billing_enabled": settings.BILLING_CHARGES_ENABLED,
        "is_free_now": not settings.BILLING_CHARGES_ENABLED,
        "global_message": (
            "All institutions are on free early access ($0). List prices below are for future billing only. "
            "Set BILLING_CHARGES_ENABLED=true when ready to charge; periods will then expire after period_days."
            if not settings.BILLING_CHARGES_ENABLED
            else "Billing charges are enabled for non-comped institutions. Expired periods become past_due."
        ),
        "plans": [_plan_to_dict(p, is_comped=not settings.BILLING_CHARGES_ENABLED) for p in plans],
        "institutions": rows,
    }


def admin_assign_plan(
    db: Session,
    institution_id: UUID,
    plan_slug: str,
    *,
    is_comped: bool | None = None,
    comp_reason: str | None = None,
    comp_end_date: datetime | None = None,
    actor: User,
) -> dict:
    from app.services.audit import write_audit_log

    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == plan_slug, SubscriptionPlan.is_active.is_(True)).first()
    if not plan:
        raise HTTPException(status_code=400, detail="Invalid subscription plan")

    sub = ensure_institution_subscription(db, institution_id)
    sub.plan_id = plan.id
    if is_comped is not None:
        sub.is_comped = is_comped
    elif not settings.BILLING_CHARGES_ENABLED:
        sub.is_comped = True
    if comp_reason is not None:
        sub.comp_reason = comp_reason.strip() or None
    elif sub.is_comped and not sub.comp_reason:
        sub.comp_reason = "Early access — DDVS is free for institutions right now"

    now = _now()
    sub.current_period_start = now
    sub.current_period_end = _compute_period_end(now, plan, is_comped=sub.is_comped)
    sub.status = SubscriptionStatus.active
    # Clear any previous comp_end_date when re-assigning (caller can set it explicitly after)
    sub.comp_end_date = None

    # Apply comp_end_date if provided (comped grant with explicit expiry)
    if comp_end_date is not None and sub.is_comped:
        sub.comp_end_date = comp_end_date

    # Keep System A (institution row) in sync with System B (subscription record)
    if inst:
        inst.selected_tier = plan.slug
        if plan.slug != "free":
            inst.billing_status = "active_paid"
            inst.paid_status = "paid"
        else:
            inst.billing_status = "trial"
            inst.paid_status = "unpaid"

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


def institution_subscribe_to_plan(
    db: Session,
    institution_id: UUID,
    plan_slug: str,
    *,
    actor: User,
) -> dict:
    """
    Immediate plan activation without card (early access / waived preview).
    When card payments are live, use create_institution_plan_checkout instead.
    """
    from app.services.audit import write_audit_log

    plan = _validate_paid_plan_slug(db, plan_slug)
    sub = ensure_institution_subscription(db, institution_id)
    if settings.BILLING_CHARGES_ENABLED and (
        plan.price_monthly_cents > 0 or (plan.price_annual_rwf or 0) > 0
    ):
        raise HTTPException(status_code=402, detail="Payment confirmation is required before activating this plan")
    charges_apply = settings.BILLING_CHARGES_ENABLED and plan.price_monthly_cents > 0
    amount_cents = plan.price_monthly_cents if charges_apply else 0
    now = _now()

    sub.plan_id = plan.id
    sub.is_comped = not charges_apply and amount_cents == 0
    if sub.is_comped and not charges_apply and plan.price_monthly_cents > 0:
        sub.comp_reason = "Early access — payment recorded as waived until billing goes live"
    elif not sub.is_comped:
        sub.comp_reason = None

    sub.current_period_start = now
    sub.current_period_end = _compute_period_end(now, plan, is_comped=sub.is_comped)
    sub.status = SubscriptionStatus.active

    period_end = sub.current_period_end
    record_status = BillingRecordStatus.paid if charges_apply else BillingRecordStatus.waived
    description = (
        f"{plan.name} plan — {plan.period_days} days"
        if charges_apply
        else f"{plan.name} plan — waived (early access preview)"
    )
    db.add(
        BillingRecord(
            institution_id=institution_id,
            plan_id=plan.id,
            amount_cents=amount_cents,
            currency=plan.currency,
            status=record_status,
            description=description,
            period_start=now,
            period_end=period_end,
            payment_provider="manual" if charges_apply else None,
        )
    )

    write_audit_log(
        db,
        action="billing.institution_subscribed",
        target_type="institution",
        target_id=str(institution_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"plan_slug": plan.slug, "amount_cents": amount_cents, "charges_apply": charges_apply},
    )
    db.commit()
    return get_institution_billing(db, institution_id)


def get_admin_finance_summary(db: Session) -> dict:
    """Revenue and payment aggregates for the super-admin business view."""
    seed_subscription_plans(db)
    records = (
        db.query(BillingRecord)
        .order_by(BillingRecord.created_at.desc())
        .limit(500)
        .all()
    )
    inst_map = {str(i.id): i for i in db.query(Institution).all()}

    total_paid_cents = sum(r.amount_cents for r in records if r.status == BillingRecordStatus.paid)
    total_waived_cents = sum(r.amount_cents for r in records if r.status == BillingRecordStatus.waived)
    by_institution: dict[str, dict] = {}

    for r in records:
        key = str(r.institution_id)
        if key not in by_institution:
            inst = inst_map.get(key)
            by_institution[key] = {
                "institution_id": key,
                "institution_name": inst.name if inst else "Unknown",
                "institution_code": inst.code if inst else "",
                "total_paid_cents": 0,
                "total_waived_cents": 0,
                "payment_count": 0,
                "last_payment_at": None,
            }
        row = by_institution[key]
        if r.status == BillingRecordStatus.paid:
            row["total_paid_cents"] += r.amount_cents
        elif r.status == BillingRecordStatus.waived:
            row["total_waived_cents"] += r.amount_cents
        if r.status in (BillingRecordStatus.paid, BillingRecordStatus.waived):
            row["payment_count"] += 1
            ts = r.created_at.isoformat()
            if not row["last_payment_at"] or ts > row["last_payment_at"]:
                row["last_payment_at"] = ts

    recent = []
    for r in records[:50]:
        inst = inst_map.get(str(r.institution_id))
        recent.append(
            {
                "id": str(r.id),
                "institution_id": str(r.institution_id),
                "institution_name": inst.name if inst else "Unknown",
                "amount_cents": r.amount_cents,
                "currency": r.currency,
                "status": r.status.value,
                "description": r.description,
                "payment_provider": getattr(r, "payment_provider", None),
                "created_at": r.created_at.isoformat(),
            }
        )

    active_paid = (
        db.query(InstitutionSubscription)
        .filter(
            InstitutionSubscription.is_comped.is_(False),
            InstitutionSubscription.status == SubscriptionStatus.active,
        )
        .count()
    )

    return {
        "billing_enabled": settings.BILLING_CHARGES_ENABLED,
        "total_paid_cents": total_paid_cents,
        "total_waived_cents": total_waived_cents,
        "total_payments": len([r for r in records if r.status in (BillingRecordStatus.paid, BillingRecordStatus.waived)]),
        "active_paid_subscriptions": active_paid,
        "currency": "USD",
        "by_institution": sorted(
            by_institution.values(),
            key=lambda x: x["total_paid_cents"],
            reverse=True,
        ),
        "recent_payments": recent,
    }


def _reminder_key_for_days(days_left: int) -> str | None:
    if days_left == 5:
        return "d5"
    if days_left == 2:
        return "d2"
    if days_left == 1:
        return "d1"
    if days_left == 0:
        return "d0"
    return None


def process_subscription_reminders_and_expiry(db: Session) -> int:
    """
    Send expiry reminders (5, 2, 1, 0 days) and downgrade expired paid plans to free.
    Returns count of actions taken (emails + downgrades).
    """
    from app.models.support import SubscriptionReminderLog
    from app.services.email_service import send_subscription_reminder, send_subscription_expired_downgrade

    if not settings.BILLING_CHARGES_ENABLED:
        return 0

    actions = 0
    free_plan = get_plan_by_slug(db, "free")

    # --- Expire comped grants with a comp_end_date in the past ---
    comped_subs = (
        db.query(InstitutionSubscription)
        .options(joinedload(InstitutionSubscription.plan))
        .filter(
            InstitutionSubscription.is_comped.is_(True),
            InstitutionSubscription.comp_end_date.isnot(None),
        )
        .all()
    )
    for sub in comped_subs:
        comp_end = getattr(sub, "comp_end_date", None)
        if comp_end is None or _now() < comp_end:
            continue
        inst = db.query(Institution).filter(Institution.id == sub.institution_id).first()
        if not inst:
            continue
        previous_plan_name = sub.plan.name if sub.plan else "Unknown"
        now = _now()
        sub.plan_id = free_plan.id
        sub.is_comped = False
        sub.comp_reason = "Comp grant expired automatically"
        sub.comp_end_date = None
        sub.current_period_start = now
        sub.current_period_end = None
        sub.status = SubscriptionStatus.active
        # Sync System A
        inst.billing_status = "trial"
        inst.paid_status = "unpaid"
        inst.selected_tier = "free"
        from app.services.audit import write_audit_log
        write_audit_log(
            db,
            action="billing.comp_expired",
            target_type="institution",
            target_id=str(inst.id),
            actor_user_id=None,
            actor_role="system",
            metadata={"previous_plan": previous_plan_name, "reason": "comp_end_date_passed"},
        )
        db.commit()
        actions += 1

    subs = (
        db.query(InstitutionSubscription)
        .options(joinedload(InstitutionSubscription.plan))
        .filter(
            InstitutionSubscription.is_comped.is_(False),
            InstitutionSubscription.current_period_end.isnot(None),
        )
        .all()
    )

    for sub in subs:
        if not sub.plan or not sub.current_period_end:
            continue
        inst = db.query(Institution).filter(Institution.id == sub.institution_id).first()
        if not inst:
            continue

        days_left = _days_remaining(sub.current_period_end)
        if days_left is None:
            continue

        if days_left > 5:
            continue

        if days_left >= 0 and sub.plan.slug != "free":
            key = _reminder_key_for_days(days_left)
            if key:
                exists = (
                    db.query(SubscriptionReminderLog)
                    .filter(
                        SubscriptionReminderLog.institution_id == sub.institution_id,
                        SubscriptionReminderLog.reminder_key == key,
                    )
                    .first()
                )
                period_end_str = sub.current_period_end.date().isoformat()
                if not exists:
                    try:
                        send_subscription_reminder(
                            institution_name=inst.name,
                            to_email=inst.official_email,
                            plan_name=sub.plan.name,
                            days_left=days_left,
                            period_end=period_end_str,
                        )
                        db.add(
                            SubscriptionReminderLog(
                                institution_id=sub.institution_id,
                                reminder_key=key,
                            )
                        )
                        db.commit()
                        actions += 1
                    except Exception:
                        db.rollback()

        if days_left <= 0 and sub.plan.slug != "free":
            expired_key = "expired"
            exists = (
                db.query(SubscriptionReminderLog)
                .filter(
                    SubscriptionReminderLog.institution_id == sub.institution_id,
                    SubscriptionReminderLog.reminder_key == expired_key,
                )
                .first()
            )
            previous_plan_name = sub.plan.name
            now = _now()
            sub.plan_id = free_plan.id
            sub.status = SubscriptionStatus.active
            sub.is_comped = False
            sub.comp_reason = "Downgraded to Free after paid plan expired — renew anytime"
            sub.current_period_start = now
            sub.current_period_end = _compute_period_end(now, free_plan, is_comped=False)

            if not exists:
                try:
                    send_subscription_expired_downgrade(
                        institution_name=inst.name,
                        to_email=inst.official_email,
                        previous_plan=previous_plan_name,
                        free_doc_limit=free_plan.document_limit_monthly or 50,
                    )
                    db.add(
                        SubscriptionReminderLog(
                            institution_id=sub.institution_id,
                            reminder_key=expired_key,
                        )
                    )
                    actions += 1
                except Exception:
                    pass
            db.commit()

    return actions
