from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from html import escape
from math import ceil
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.core.billing_config import DEFAULT_TRIAL_DOC_QUOTA
from app.core.config import settings
from app.models.billing import BillingRecord, InstitutionSubscription, SubscriptionPlan
from app.models.document import Document
from app.models.enums import BillingRecordStatus, DocumentStatus, SubscriptionStatus
from app.models.institution import Institution
from app.models.user import User


def _feat(*labels: str) -> list[dict]:
    return [{"key": f"f{i}", "label": label, "included": True} for i, label in enumerate(labels)]


def documents_feature(per_month: int) -> str:
    """The document allowance in one wording for every plan, built from the limit itself."""
    return f"Up to {per_month:,} documents / month ({per_month * 12:,} / year)"


# Live catalog slugs that include template generation (see DEFAULT_PLANS features).
# Legacy professional/enterprise rows are deactivated on seed and must not grant access.
TEMPLATE_ENTITLED_PLAN_SLUGS = frozenset({"growth", "institutional"})

# Catalog list prices. Effective charge is $0 while early access / charges off.
DEFAULT_PLANS = [
    {
        "slug": "free",
        "name": "Free",
        "description": "Try everything free for 90 days or your first 150 documents, whichever comes first.",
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
        "badge": "Free trial",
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
        "overage_per_doc_rwf": 0,
        "currency": "RWF",
        "document_limit_monthly": 150,
        "user_limit": 10,
        "features": _feat(
            documents_feature(150),
            "Up to 10 team users",
            "Public QR verification",
            "Stamped PDF + digital signature",
            "Maker-checker approvals",
            "Email support",
        ),
        "badge": None,
        "cta_label": "Choose Starter",
        "billing_interval": "month",
        "period_days": 30,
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
        "price_annual_rwf": 300000,
        "overage_per_doc_rwf": 0,
        "currency": "RWF",
        "document_limit_monthly": 350,
        "user_limit": 25,
        "features": _feat(
            documents_feature(350),
            "Up to 25 team users",
            "Bulk CSV + PDF registration",
            "Template-based document generation",
            "Verification analytics",
            "Maker-checker approvals",
            "Priority email support",
        ),
        "badge": "Most popular",
        "cta_label": "Choose Growth",
        "billing_interval": "month",
        "period_days": 30,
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
        "price_annual_rwf": 600000,
        "overage_per_doc_rwf": 0,
        "currency": "RWF",
        "document_limit_monthly": 700,
        "user_limit": 100,
        "features": _feat(
            documents_feature(700),
            "Up to 100 team users",
            "Bulk CSV + PDF registration",
            "Template-based document generation",
            "Verification analytics",
            "Dispute workflow",
            "Priority support",
        ),
        "badge": None,
        "cta_label": "Choose Institutional",
        "billing_interval": "month",
        "period_days": 30,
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



def is_paid_plan_in_force(sub: InstitutionSubscription) -> bool:
    """A plan someone actually paid for (not a free grant). It always expires and is always capped,
    whether or not the global "charges" switch is on; that switch only controls card checkout."""
    return bool(sub.plan and sub.plan.slug != "free" and not sub.is_comped)


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _naive_utc(value: datetime) -> datetime:
    return value.astimezone(timezone.utc).replace(tzinfo=None) if value.tzinfo else value


def plan_payment_terms(plan: SubscriptionPlan, interval: str | None = None) -> tuple[int, int]:
    """Return the price in currency minor units and purchased duration.

    RWF is a zero-decimal currency; the legacy amount_cents ledger column stores
    whole francs for RWF and cents for legacy USD plans.
    """
    if interval not in (None, "monthly", "annual"):
        raise HTTPException(status_code=400, detail="Billing is monthly")
    # Billing is monthly only. An older "annual" choice is read as monthly: one month, at the monthly price
    # (which is kept as one tenth of the figure stored in price_annual_rwf).
    if plan.currency.upper() == "RWF":
        return (plan.price_annual_rwf or 0) // 10, 30
    return plan.price_monthly_cents or 0, 30


def _sync_institution_entitlement(db: Session, sub: InstitutionSubscription, *, paid: bool = False) -> None:
    """Keep trial gating aligned with the subscription in the same transaction."""
    inst = db.query(Institution).filter(Institution.id == sub.institution_id).first()
    if not inst:
        return
    if sub.plan and sub.plan.slug != "free" and sub.status == SubscriptionStatus.active:
        inst.billing_status = "active_paid"
        inst.trial_paused = False
        inst.trial_paused_at = None
        if paid:
            inst.paid_status = "paid"
    elif sub.status != SubscriptionStatus.active:
        inst.billing_status = "expired"
    elif inst.billing_status == "active_paid":
        trial_end = inst.trial_end_date
        quota = inst.trial_doc_quota if inst.trial_doc_quota is not None else 150
        inst.billing_status = "expired" if (
            (trial_end and _now() >= _naive_utc(trial_end)) or (inst.docs_issued_count or 0) >= quota
        ) else "trial"


def align_subscription_to_confirmed_payment(db: Session, institution_id: UUID) -> bool:
    """Make the subscription the plan that was paid for, in this same transaction.

    A payment claim only records the chosen plan. Approval is what turns that
    choice into the institution's current subscription. Until paid_status is
    paid, the dashboard keeps the plan it already has.
    """
    sub = ensure_institution_subscription(db, institution_id)
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst or inst.paid_status != "paid":
        return False
    slug = (inst.selected_tier or "").strip().lower()
    if not slug or slug == "free":
        return False
    plan = (
        db.query(SubscriptionPlan)
        .filter(SubscriptionPlan.slug == slug, SubscriptionPlan.is_active.is_(True))
        .first()
    )
    if not plan:
        return False
    # Already the paid plan. Do not reopen an expired period on the next page load.
    if sub.plan_id == plan.id and not sub.is_comped:
        if sub.current_period_end is not None or sub.status != SubscriptionStatus.active:
            return False
        now = _naive_utc(inst.payment_confirmed_at or inst.last_payment_date or _now())
        _, duration = plan_payment_terms(plan, inst.payment_claim_interval)
        sub.current_period_start = now
        sub.current_period_end = now + timedelta(days=duration)
        inst.billing_status = "active_paid"
        inst.selected_tier = plan.slug
        db.flush()
        return True

    now = _naive_utc(inst.payment_confirmed_at or inst.last_payment_date or _now())
    _, duration = plan_payment_terms(plan, inst.payment_claim_interval)
    sub.plan = plan
    sub.carried_documents = 0  # a different plan starts with nothing carried over
    sub.is_comped = False
    sub.comp_reason = None
    sub.comp_end_date = None
    sub.status = SubscriptionStatus.active
    sub.current_period_start = now
    sub.current_period_end = now + timedelta(days=duration)
    inst.billing_status = "active_paid"
    inst.selected_tier = plan.slug
    db.flush()
    return True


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
    if sub.is_comped and comp_end is not None and _now() >= _naive_utc(comp_end):
        free_plan = get_plan_by_slug(db, "free")
        sub.plan = free_plan
        sub.carried_documents = 0  # a different plan starts with nothing carried over
        sub.is_comped = False
        sub.comp_reason = "Comp grant expired automatically"
        sub.comp_end_date = None
        sub.current_period_end = None
        sub.status = SubscriptionStatus.active
        _sync_institution_entitlement(db, sub)
        return sub

    if sub.is_comped or (not settings.BILLING_CHARGES_ENABLED and not is_paid_plan_in_force(sub)):
        if sub.current_period_end is not None and sub.is_comped:
            sub.current_period_end = None
        if sub.status == SubscriptionStatus.past_due and sub.is_comped:
            sub.status = SubscriptionStatus.active
        return sub

    if sub.plan and sub.plan.slug == "free":
        sub.current_period_end = None
        _sync_institution_entitlement(db, sub)
        return sub

    if sub.current_period_end is None and sub.plan:
        sub.current_period_end = _compute_period_end(
            sub.current_period_start or _now(), sub.plan, is_comped=False
        )

    if (
        sub.current_period_end
        and _now() >= _naive_utc(sub.current_period_end)
        and sub.status == SubscriptionStatus.active
    ):
        sub.status = SubscriptionStatus.past_due
        _sync_institution_entitlement(db, sub)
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


def counting_since(sub: InstitutionSubscription | None) -> datetime:
    """The moment this institution's documents start counting against its limit.

    A plan someone paid for counts from the day the payment was confirmed (the start of the paid period), so
    documents issued earlier (during the free trial, or under an older plan) never use up the new allowance, and
    the allowance does not reset on the 1st of a calendar month in the middle of a paid period. Anything else
    (the free plan, a complimentary grant) keeps counting from the 1st of the month.

    When an early renewal is waiting (the new period starts in the future), the period running now began one
    period earlier, so that is where counting starts.
    """
    if sub is None or sub.plan is None or not is_paid_plan_in_force(sub) or sub.current_period_start is None:
        return _month_start()
    start = _naive_utc(sub.current_period_start)
    if start > _now():
        start -= timedelta(days=30)  # billing is monthly only; this only happens for a renewal queued by the old rule
    return start


def effective_document_limit(sub: InstitutionSubscription | None) -> int | None:
    """Documents allowed in the current period: the plan's own limit plus anything carried over from an early
    renewal. None means no limit."""
    if sub is None or sub.plan is None or sub.plan.document_limit_monthly is None:
        return None
    return sub.plan.document_limit_monthly + max(sub.carried_documents or 0, 0)


def _usage_counts(db: Session, institution_id: UUID, sub: InstitutionSubscription | None = None) -> dict:
    month_start = counting_since(sub)
    documents_this_month = (
        db.query(func.count(Document.id))
        .filter(
            Document.institution_id == institution_id,
            Document.created_at >= month_start,
            Document.deleted_at.is_(None),
            # A submission waiting for approval is not an issued document yet: it has no stamp and cannot be verified.
            Document.status != DocumentStatus.pending_approval,
        )
        .scalar()
        or 0
    )
    documents_total = (
        db.query(func.count(Document.id))
        .filter(Document.institution_id == institution_id, Document.deleted_at.is_(None))
        .scalar()
        or 0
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
    # Serialize issuance per institution, including the monthly usage check, until
    # the surrounding document transaction commits or rolls back.
    db.query(Institution).filter(Institution.id == institution_id).populate_existing().with_for_update().first()
    align_subscription_to_confirmed_payment(db, institution_id)
    sub = ensure_institution_subscription(db, institution_id)
    evaluate_subscription_period(db, sub)

    if sub.is_comped or not (settings.BILLING_CHARGES_ENABLED or is_paid_plan_in_force(sub)):
        return

    if sub.status != SubscriptionStatus.active:
        raise HTTPException(
            status_code=402,
            detail="Your subscription is past due. Update billing before issuing more documents.",
        )

    plan = sub.plan
    if plan is None:
        return

    usage = _usage_counts(db, institution_id, sub)
    doc_limit = effective_document_limit(sub)
    if doc_limit is not None and usage["documents_this_month"] >= doc_limit:
        raise HTTPException(
            status_code=402,
            detail=(
                f"Monthly document limit reached ({doc_limit}). "
                "Upgrade your plan or wait until next month."
            ),
        )


def assert_batch_fits_plan(db: Session, institution_id: UUID, count: int) -> None:
    """Refuse a whole batch up front when it would cross this month's plan limit (nothing is issued)."""
    assert_can_issue_document(db, institution_id)
    sub = ensure_institution_subscription(db, institution_id)
    if sub.is_comped or not (settings.BILLING_CHARGES_ENABLED or is_paid_plan_in_force(sub)) or sub.plan is None:
        return
    limit = effective_document_limit(sub)
    if limit is None:
        return
    used = _usage_counts(db, institution_id, sub)["documents_this_month"]
    remaining = max(limit - used, 0)
    if count > remaining:
        raise HTTPException(
            status_code=402,
            detail=(
                f"This batch has {count} documents but your {sub.plan.name} plan has {remaining} left this month "
                f"({used} of {limit} used). Remove some documents or upgrade your plan, then try again. "
                "Nothing has been issued."
            ),
        )


def document_allowance(db: Session, institution_id: UUID) -> dict:
    """How many more documents this institution may issue right now, and why.

    One answer for the screens (the usage page, the bulk flow) so they never disagree with the
    server's own refusal. ``kind`` is "plan" (a paid plan's monthly limit), "trial" (the free trial's
    quota) or "none" (nothing limits issuing). ``blocked`` means nothing at all can be issued now.
    """

    align_subscription_to_confirmed_payment(db, institution_id)
    sub = ensure_institution_subscription(db, institution_id)
    evaluate_subscription_period(db, sub)
    inst = db.query(Institution).filter(Institution.id == institution_id).first()

    result: dict = {
        "kind": "none", "plan_name": sub.plan.name if sub.plan else None, "limit": None, "used": 0,
        "remaining": None, "days_left": None, "period_ends": None, "blocked": False, "blocked_reason": None,
    }
    paid_in_force = not sub.is_comped and (settings.BILLING_CHARGES_ENABLED or is_paid_plan_in_force(sub))
    if paid_in_force and sub.plan is not None and sub.plan.document_limit_monthly is not None:
        limit = effective_document_limit(sub)
        used = _usage_counts(db, institution_id, sub)["documents_this_month"]
        since = counting_since(sub)
        earlier = (
            db.query(func.count(Document.id))
            .filter(
                Document.institution_id == institution_id,
                Document.deleted_at.is_(None),
                Document.status != DocumentStatus.pending_approval,
                Document.created_at < since,
            )
            .scalar()
            or 0
        )
        result.update(
            kind="plan", limit=limit, used=used, remaining=max(limit - used, 0),
            days_left=_days_remaining(sub.current_period_end),
            period_ends=sub.current_period_end.isoformat() if sub.current_period_end else None,
            period_started=since.isoformat(), issued_before_period=earlier, carried=sub.carried_documents or 0,
        )
        if sub.status != SubscriptionStatus.active:
            result.update(blocked=True, blocked_reason="Your subscription is past due. Update billing before issuing more documents.")
        elif result["remaining"] == 0:
            result.update(blocked=True, blocked_reason=f"Your {sub.plan.name} plan's {limit} documents for this month are used up.")
        return result

    on_trial = (
        inst is not None
        and getattr(settings, "ENABLE_PAYMENT_TRIAL_MODULE", True)
        and inst.billing_status in {"trial", "expired"}
        and (inst.trial_end_date is not None or inst.trial_start_date is not None)
    )
    if on_trial:
        quota = inst.trial_doc_quota or DEFAULT_TRIAL_DOC_QUOTA
        used = inst.docs_issued_count or 0
        result.update(
            kind="trial", plan_name="Free trial", limit=quota, used=used, remaining=max(quota - used, 0),
            days_left=_days_remaining(inst.trial_end_date),
            period_ends=inst.trial_end_date.isoformat() if inst.trial_end_date else None,
        )
        if inst.trial_paused:
            result.update(blocked=True, blocked_reason="Your trial is paused. Contact support to resume it.")
        elif inst.billing_status == "expired" or result["remaining"] == 0 or result["days_left"] == 0:
            result.update(blocked=True, blocked_reason="Your free trial has ended. Choose a plan to keep issuing documents.")
    return result


def _days_remaining(period_end: datetime | None) -> int | None:
    if period_end is None:
        return None
    delta = _naive_utc(period_end) - _now()
    return max(0, ceil(delta.total_seconds() / 86400))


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


_ALLOWANCE_LINE = re.compile(r"\b(docs?|documents?)\b.*\b(mo|month|year|yr)\b|\b(mo|month|year|yr)\b.*\b(docs?|documents?)\b", re.I)


def features_with_live_allowance(plan: SubscriptionPlan) -> list:
    """The plan's feature list with the document-allowance line rebuilt from the real monthly limit,
    so the card can never show a number that disagrees with what the plan actually allows."""
    features = list(plan.features) if isinstance(plan.features, list) else []
    if plan.slug == "free" or plan.document_limit_monthly is None:
        return features
    line = {"key": "documents", "label": documents_feature(plan.document_limit_monthly), "included": True}
    kept = [f for f in features if not (isinstance(f, dict) and _ALLOWANCE_LINE.search(str(f.get("label", ""))))]
    return [line, *kept]


def _plan_to_dict(plan: SubscriptionPlan, *, is_comped: bool = True) -> dict:
    effective_rwf = _effective_price_rwf(plan, is_comped)
    # Monthly RWF = annual / 10  (annual = 10 months paid, 2 months free)
    price_annual_rwf = plan.price_annual_rwf or 0
    price_monthly_rwf = plan.price_annual_rwf // 10 if plan.price_annual_rwf else 0
    effective_monthly_rwf = effective_rwf // 10 if effective_rwf else 0
    features = features_with_live_allowance(plan)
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
    align_subscription_to_confirmed_payment(db, institution_id)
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

    usage = _usage_counts(db, institution_id, sub)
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

    quota = inst.trial_doc_quota if inst and inst.trial_doc_quota is not None else DEFAULT_TRIAL_DOC_QUOTA
    if inst and plan.slug == "free" and inst.billing_status == "trial" and not inst.trial_paused:
        if (inst.docs_issued_count or 0) >= quota or (inst.trial_end_date and _now() >= _naive_utc(inst.trial_end_date)):
            inst.billing_status = "expired"
            db.commit()

    effective_cents = _effective_price_cents(plan, sub.is_comped)
    free_now = effective_cents == 0 and _effective_price_rwf(plan, sub.is_comped) == 0
    is_paid_plan = plan.slug != "free"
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
            f"Your institution is on a free trial: up to {quota} documents or 90 days, whichever comes first. "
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
            **({key: getattr(inst, key, None) for key in (
                "billing_status", "paid_status", "selected_tier", "payment_claim_interval",
                "trial_doc_quota", "docs_issued_count", "trial_paused",
                "payment_claim_reference", "payment_rejection_reason",
            )} if inst else {}),
            **({key: getattr(inst, key).isoformat() if getattr(inst, key, None) else None for key in (
                "trial_start_date", "trial_end_date", "trial_paused_at", "payment_claim_submitted_at", "payment_confirmed_at",
            )} if inst else {}),
        },
        **payment_cfg,
        "subscription": {
            "status": sub.status.value,
            "is_comped": sub.is_comped,
            "comp_reason": sub.comp_reason,
            "comp_end_date": sub.comp_end_date.isoformat() if sub.comp_end_date else None,
            "started_at": sub.started_at.isoformat() if sub.started_at else None,
            "current_period_start": sub.current_period_start.isoformat() if sub.current_period_start else None,
            "current_period_end": sub.current_period_end.isoformat() if sub.current_period_end else None,
            "days_remaining": _days_remaining(sub.current_period_end),
            "expires": sub.current_period_end is not None,
        },
        "plan": _plan_to_dict(plan, is_comped=sub.is_comped),
        "effective_price_monthly_cents": effective_cents,
        "display_message": display_message,
        "usage": {**usage, "document_limit": effective_document_limit(sub), "carried_documents": sub.carried_documents or 0},
        "available_plans": [_plan_to_dict(p, is_comped=False) for p in available],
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
    period_days: int | None = None,
    commit: bool = True,
) -> None:
    """Atomically activate the purchased period and update both entitlement stores."""
    from app.services.audit import write_audit_log

    sub = ensure_institution_subscription(db, institution_id)
    now = _now()

    # Renewing the same paid plan before it ends keeps everything that was paid for: the unused days are
    # kept (the new period is added after them) and the unused documents are carried into the new period.
    # The new period's counting starts now, so it is "this plan's documents + what was left", used from zero.
    days = period_days or max(1, plan.period_days or 30)
    paid_until = now
    carried = 0
    if sub.plan_id == plan.id and not sub.is_comped and sub.current_period_end:
        old_end = _naive_utc(sub.current_period_end)
        paid_until = max(now, old_end)
        if old_end > now:
            limit_now = effective_document_limit(sub)
            if limit_now is not None:
                used_now = _usage_counts(db, institution_id, sub)["documents_this_month"]
                carried = max(limit_now - used_now, 0)
    sub.plan = plan
    sub.is_comped = False
    sub.comp_reason = None
    sub.comp_end_date = None
    sub.carried_documents = carried
    sub.current_period_start = now
    sub.current_period_end = paid_until + timedelta(days=days)
    sub.status = SubscriptionStatus.active
    if stripe_customer_id:
        sub.payment_customer_id = str(stripe_customer_id)

    billing_record.status = BillingRecordStatus.paid
    billing_record.payment_provider = payment_provider
    billing_record.provider_reference = provider_reference
    billing_record.period_start = sub.current_period_start
    billing_record.period_end = sub.current_period_end
    billing_record.description = f"{plan.name} plan — {plan.period_days} days ({payment_provider})"

    _sync_institution_entitlement(db, sub, paid=True)
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if inst:
        inst.selected_tier = plan.slug
        inst.last_payment_date = now
        inst.payment_confirmed_at = now
        inst.payment_confirmed_by_id = actor.id if actor else None
        inst.payment_method = payment_provider
        inst.payment_rejection_reason = None
        if payment_provider != "stripe":
            inst.momo_transaction_reference = provider_reference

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
    if commit:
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
    from app.services.payment_service import (
        card_payments_configured,
        create_card_checkout,
        payment_public_config,
    )

    plan = _validate_paid_plan_slug(db, plan_slug)
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    if card_payments_configured() and plan_payment_terms(plan)[0] > 0:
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


def confirm_institution_payment_claim(
    db: Session,
    institution_id: UUID,
    reference: str,
    method: str,
    *,
    actor: User,
    notes: str | None = None,
) -> Institution:
    """Confirm a manual receipt once and retain a ledger entry for reconciliation."""
    method = method.strip().lower()
    if method not in {"momo_personal", "mobile_money", "bank_transfer", "cash", "other"}:
        raise HTTPException(status_code=400, detail="Invalid payment method")
    reference = reference.strip()
    if not 2 <= len(reference) <= 100:
        raise HTTPException(status_code=400, detail="Provide a payment reference between 2 and 100 characters")
    inst = db.query(Institution).filter(Institution.id == institution_id).with_for_update().first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")
    plan = _validate_paid_plan_slug(db, inst.selected_tier or "starter")
    existing = db.query(BillingRecord).filter(
        BillingRecord.provider_reference == reference,
        BillingRecord.status == BillingRecordStatus.paid,
    ).first()
    if existing:
        if existing.institution_id != institution_id or existing.plan_id != plan.id:
            raise HTTPException(status_code=409, detail="This payment reference has already been recorded")
        return inst
    amount, duration = plan_payment_terms(plan, inst.payment_claim_interval)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="The selected plan has no payable price")
    record = BillingRecord(
        institution_id=institution_id, plan_id=plan.id, amount_cents=amount,
        currency=plan.currency, status=BillingRecordStatus.pending,
        description=f"{plan.name} payment confirmation",
    )
    db.add(record)
    activate_institution_plan_after_payment(
        db, institution_id=institution_id, plan=plan, billing_record=record,
        payment_provider=method, provider_reference=reference, actor=actor,
        period_days=duration, commit=False,
    )
    if notes and notes.strip():
        sub = ensure_institution_subscription(db, institution_id)
        note_line = f"[{_now().isoformat()}] {method} ref {reference}: {notes.strip()}"
        sub.notes = f"{sub.notes}\n{note_line}" if sub.notes else note_line
    align_subscription_to_confirmed_payment(db, institution_id)
    db.commit()
    return inst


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
    # Locked, so that two clicks at the same moment are handled one after the other.
    inst = db.query(Institution).filter(Institution.id == institution_id).with_for_update().first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")
    if db.query(BillingRecord).filter(
        BillingRecord.provider_reference == reference,
        BillingRecord.status == BillingRecordStatus.paid,
    ).first():
        # One payment buys one month: the same reference twice would give a second month for free.
        raise HTTPException(status_code=409, detail="This payment reference has already been recorded")

    now = _now()
    period_end = _compute_period_end(now, plan, is_comped=False)
    amount = amount_cents if amount_cents is not None else plan_payment_terms(plan)[0]
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be positive")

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


def admin_update_plan(
    db: Session,
    plan_slug: str,
    *,
    monthly_price_rwf: int | None = None,
    document_limit_monthly: int | None = None,
    user_limit: int | None = None,
    description: str | None = None,
    is_selectable: bool | None = None,
    actor: User,
) -> dict:
    """Let the super admin change a paid plan. The next page load, payment claim or document
    issued uses the new values: nothing is cached and there is no restart."""
    from app.services.audit import write_audit_log

    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == plan_slug).with_for_update().first()
    if plan is None or plan.slug == "free":
        raise HTTPException(status_code=404, detail="Plan not found")
    before = {"monthly_price_rwf": (plan.price_annual_rwf or 0) // 10, "document_limit_monthly": plan.document_limit_monthly,
              "user_limit": plan.user_limit, "is_selectable": plan.is_selectable}
    if monthly_price_rwf is not None:
        if monthly_price_rwf <= 0:
            raise HTTPException(status_code=400, detail="The monthly price must be more than zero.")
        plan.price_annual_rwf = monthly_price_rwf * 10  # the monthly price is a tenth of the stored yearly one
    if document_limit_monthly is not None:
        if document_limit_monthly < 1:
            raise HTTPException(status_code=400, detail="The monthly document limit must be at least 1.")
        plan.document_limit_monthly = document_limit_monthly
        features = list(plan.features) if isinstance(plan.features, list) else []
        if features and isinstance(features[0], dict) and "documents / month" in str(features[0].get("label", "")):
            features[0] = {**features[0], "label": documents_feature(document_limit_monthly)}
            plan.features = features
    if user_limit is not None:
        if user_limit < 1:
            raise HTTPException(status_code=400, detail="The user limit must be at least 1.")
        plan.user_limit = user_limit
    if description is not None:
        plan.description = description.strip()[:500]
    if is_selectable is not None:
        plan.is_selectable = is_selectable

    # The ladder must make sense: a higher plan never costs less or allows fewer documents than the one below.
    free = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == "free").first()
    ladder = ([free] if free else []) + (
        db.query(SubscriptionPlan)
        .filter(SubscriptionPlan.slug.in_(["starter", "growth", "institutional"]), SubscriptionPlan.is_active.is_(True))
        .order_by(SubscriptionPlan.sort_order.asc())
        .all()
    )
    for lower, higher in zip(ladder, ladder[1:]):
        if (higher.document_limit_monthly or 0) < (lower.document_limit_monthly or 0):
            db.rollback()  # discard the rejected edit
            raise HTTPException(status_code=400, detail=f"{higher.name} cannot allow fewer documents than {lower.name}.")
        if (higher.price_annual_rwf or 0) < (lower.price_annual_rwf or 0):
            db.rollback()  # discard the rejected edit
            raise HTTPException(status_code=400, detail=f"{higher.name} cannot cost less than {lower.name}.")

    write_audit_log(
        db, action="billing.plan_edited", target_type="subscription_plan", target_id=plan.slug,
        actor_user_id=actor.id, actor_role=actor.role.value,
        metadata={"before": before, "after": {"monthly_price_rwf": (plan.price_annual_rwf or 0) // 10,
                  "document_limit_monthly": plan.document_limit_monthly, "user_limit": plan.user_limit,
                  "is_selectable": plan.is_selectable}},
    )
    db.commit()
    return _plan_to_dict(plan, is_comped=False)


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
        usage = _usage_counts(db, inst.id, sub)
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
                "billing_status": inst.billing_status,
                "paid_status": inst.paid_status,
                "selected_tier": inst.selected_tier,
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
    sub.plan = plan
    sub.carried_documents = 0  # a different plan starts with nothing carried over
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
            inst.paid_status = "unpaid" if sub.is_comped else inst.paid_status
            inst.trial_paused = False
            inst.trial_paused_at = None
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

    sub.plan = plan
    sub.carried_documents = 0  # a different plan starts with nothing carried over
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

    sub.comp_end_date = None
    _sync_institution_entitlement(db, sub)
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if inst:
        inst.selected_tier = plan.slug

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
    if days_left == 14:
        return "d14"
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
    """Reconcile exact expiry timestamps and queue one reminder per purchased period."""
    from hashlib import sha256

    from app.models.support import SubscriptionReminderLog
    from app.services.audit import write_audit_log
    from app.services.outbox_service import queue_transactional_email

    actions = 0
    now = _now()
    # Serialize maintenance per subscription across multiple server workers.
    subscriptions = db.query(InstitutionSubscription).with_for_update(skip_locked=True).all()
    for sub in subscriptions:
        if not sub.plan or sub.plan.slug == "free":
            continue
        end = sub.comp_end_date if sub.is_comped else sub.current_period_end
        if end is None:
            continue
        end = _naive_utc(end)
        inst = db.query(Institution).filter(Institution.id == sub.institution_id).first()
        if not inst:
            continue
        previous_plan = sub.plan.name
        expired = now >= end
        days_left = max(0, ceil((end - now).total_seconds() / 86400))
        reminder = "expired" if expired else _reminder_key_for_days(days_left)
        if reminder is None:
            continue

        # The existing unique key now includes the period, so renewal reminders
        # are not permanently suppressed by notifications from an earlier year.
        period_key = sha256(end.isoformat().encode()).hexdigest()[:12]
        key = f"{period_key}:{reminder}"
        exists = db.query(SubscriptionReminderLog).filter(
            SubscriptionReminderLog.institution_id == inst.id,
            SubscriptionReminderLog.reminder_key == key,
        ).first()
        if not exists:
            subject = "DDVS subscription expired" if expired else f"DDVS subscription expires in {days_left} day(s)"
            body = (
                f"<p>Hello {escape(inst.name)},</p><p>Your {escape(previous_plan)} plan "
                + ("has expired." if expired else f"expires on {end.date().isoformat()}.")
                + " Please review Billing in your dashboard. Verification of previously issued documents remains available.</p>"
            )
            queue_transactional_email(db, inst.official_email, subject, body, {
                "institution_id": str(inst.id), "notice": reminder, "period_end": end.isoformat(),
            })
            db.add(SubscriptionReminderLog(institution_id=inst.id, reminder_key=key))
            actions += 1

        if expired:
            was_comped = sub.is_comped
            # Update both stores before committing; a billing read cannot restore
            # an expired paid plan from stale institution flags.
            inst.billing_status = "expired"
            sub.plan = get_plan_by_slug(db, "free")
            sub.carried_documents = 0  # a different plan starts with nothing carried over
            sub.is_comped = False
            sub.comp_end_date = None
            sub.comp_reason = "Complimentary grant expired" if was_comped else "Paid subscription expired"
            sub.current_period_start = now
            sub.current_period_end = None
            sub.status = SubscriptionStatus.active
            write_audit_log(db, action="billing.comp_expired" if was_comped else "billing.subscription_expired",
                target_type="institution", target_id=str(inst.id), actor_user_id=None, actor_role="system",
                metadata={"previous_plan": previous_plan, "period_end": end.isoformat()})
            actions += 1
    db.commit()
    return actions
