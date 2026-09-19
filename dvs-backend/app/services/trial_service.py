"""
DDVS Phase One Trial & Billing Service
Handles trial lifecycle, quota tracking, atomic increments, notification stubs, and audit logging.
"""

import logging
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.billing_config import (
    DEFAULT_GRACE_PERIOD_DAYS,
    DEFAULT_TRIAL_DAYS,
    DEFAULT_TRIAL_DOC_QUOTA,
    INITIAL_PRICING_TIERS,
)
from app.core.config import settings
from app.models.billing import SubscriptionPlan
from app.models.institution import Institution
from app.models.user import User
from app.services.audit import write_audit_log

logger = logging.getLogger("ddvs.trial_service")


def seed_default_pricing_tiers(db: Session) -> list[SubscriptionPlan]:
    """Ensure pricing tiers are seeded in DB without hardcoding prices in business logic.

    Q19 fix: INSERT-ONLY — existing rows are never overwritten so that
    operator-adjusted prices survive restarts and public pricing requests.
    """
    for tier in INITIAL_PRICING_TIERS:
        exists = (
            db.query(SubscriptionPlan.id)
            .filter(SubscriptionPlan.slug == tier["tier_key"])
            .scalar()
        )
        if not exists:
            plan = SubscriptionPlan(
                slug=tier["tier_key"],
                name=tier["name"],
                description=tier["description"],
                price_annual_rwf=tier["price_rwf_annual"],
                overage_per_doc_rwf=tier["overage_per_doc_rwf"],
                document_limit_monthly=tier["doc_quota_annual"],
                currency="RWF",
                billing_interval="year",
                period_days=365,
                trial_days=DEFAULT_TRIAL_DAYS,
                is_public=True,
                is_active=True,
                is_selectable=True,
            )
            db.add(plan)
    db.commit()
    return db.query(SubscriptionPlan).filter(SubscriptionPlan.is_active == True).all()



def initialize_institution_trial(
    db: Session,
    institution: Institution,
    selected_tier: str,
    actor: User | None = None,
) -> Institution:
    """Initialize trial parameters upon institution onboarding acknowledgment."""
    now = datetime.now(timezone.utc)
    institution.trial_start_date = now
    institution.trial_end_date = now + timedelta(days=DEFAULT_TRIAL_DAYS)
    institution.trial_doc_quota = DEFAULT_TRIAL_DOC_QUOTA
    institution.docs_issued_count = 0
    institution.selected_tier = selected_tier.lower()
    institution.billing_status = "trial"
    institution.paid_status = "unpaid"
    institution.trial_paused = False


    write_audit_log(
        db,
        action="billing_trial_initialized",
        target_type="Institution",
        target_id=str(institution.id),
        actor_user_id=actor.id if actor else None,
        actor_role=actor.role.value if actor and getattr(actor, "role", None) else None,
        metadata={
            "selected_tier": selected_tier,
            "trial_start_date": now.isoformat(),
            "trial_end_date": institution.trial_end_date.isoformat(),
            "trial_doc_quota": DEFAULT_TRIAL_DOC_QUOTA,
        },
    )
    db.commit()
    return institution


def _to_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def check_issuance_permitted(institution: Institution) -> None:
    """Check whether institution is permitted to issue a new document under trial/billing rules."""
    if not getattr(settings, "ENABLE_PAYMENT_TRIAL_MODULE", True):
        return  # Feature flag disabled: unrestricted issuance

    if getattr(institution, "trial_paused", False):
        raise HTTPException(
            status_code=402,
            detail="Your institution trial is currently paused pending internal approval. Contact support to resume.",
        )

    # Allow issuance during active_paid status
    if getattr(institution, "billing_status", "trial") == "active_paid":
        return

    # Check dual-condition trial expiry (quota or duration)
    now = datetime.now(timezone.utc)
    docs_issued = getattr(institution, "docs_issued_count", 0) or 0
    quota = getattr(institution, "trial_doc_quota", DEFAULT_TRIAL_DOC_QUOTA) or DEFAULT_TRIAL_DOC_QUOTA
    trial_end = _to_utc(getattr(institution, "trial_end_date", None))

    # If trial parameter is uninitialized (legacy mock data), permit issuance
    if trial_end is None and docs_issued == 0 and not getattr(institution, "trial_start_date", None):
        return

    is_quota_exceeded = docs_issued >= quota
    is_date_expired = trial_end is not None and now > trial_end
    is_billing_expired = getattr(institution, "billing_status", "trial") == "expired"

    if is_quota_exceeded or is_date_expired or is_billing_expired:
        if hasattr(institution, "billing_status") and getattr(institution, "billing_status", "trial") == "trial":
            setattr(institution, "billing_status", "expired")
        raise HTTPException(
            status_code=403,
            detail={
                "code": "TRIAL_EXPIRED_ISSUANCE_BLOCKED",
                "message": "You've reached the end of your free trial. Choose a plan to keep issuing documents.",
                "docs_issued_count": docs_issued,
                "trial_doc_quota": quota,
            },
        )



def atomic_increment_document_count(db: Session, institution: Institution) -> None:
    """Atomically increment the docs_issued_count during document creation.

    Q17 fix: Uses a SQL-level UPDATE (docs_issued_count = docs_issued_count + 1)
    instead of a Python read+write so concurrent transactions cannot lose counts
    or exceed quotas due to read-then-write races.
    """
    if not getattr(settings, "ENABLE_PAYMENT_TRIAL_MODULE", True):
        return

    # SQL atomic increment — safe under concurrent transactions
    db.execute(
        update(Institution)
        .where(Institution.id == institution.id)
        .values(docs_issued_count=Institution.docs_issued_count + 1)
        .execution_options(synchronize_session=False)
    )
    db.flush()
    # Refresh to read the committed value for threshold checks.
    # Guard: only call db.refresh on real ORM-managed Institution instances —
    # some integration test fixtures pass SimpleNamespace objects.
    if isinstance(institution, Institution):
        db.refresh(institution)
        new_count = institution.docs_issued_count or 0
    else:
        # SimpleNamespace / mock: read the attribute directly (no ORM refresh)
        new_count = getattr(institution, "docs_issued_count", 0) or 0
    quota = getattr(institution, "trial_doc_quota", DEFAULT_TRIAL_DOC_QUOTA) or DEFAULT_TRIAL_DOC_QUOTA

    if new_count == int(quota * 0.8):
        inst_name = getattr(institution, "name", "Institution")
        inst_id = getattr(institution, "id", "")
        inst_email = getattr(institution, "official_email", None)
        logger.info(
            f"Institution {inst_name} ({inst_id}) reached 80% trial quota "
            f"({new_count}/{quota} docs)."
        )
        if inst_email:
            from app.services.outbox_service import queue_transactional_email
            queue_transactional_email(
                db=db,
                recipient=inst_email,
                subject=f"DDVS Trial Quota Alert — 80% Used ({inst_name})",
                body=f"<p>Hello {inst_name},</p><p>Your institution has used <strong>{new_count}</strong> of your <strong>{quota}</strong> free document issuance quota (80%) on DDVS.</p>",
                metadata={"institution_id": str(inst_id), "notice": "quota_80_percent"},
            )

    if new_count >= quota and getattr(institution, "billing_status", "trial") == "trial":
        # Mark expired using another atomic UPDATE to avoid race on billing_status
        db.execute(
            update(Institution)
            .where(Institution.id == institution.id, Institution.billing_status == "trial")
            .values(billing_status="expired")
            .execution_options(synchronize_session=False)
        )
        db.flush()
        db.refresh(institution)
        inst_name = getattr(institution, "name", "Institution")
        inst_id = getattr(institution, "id", "")
        inst_email = getattr(institution, "official_email", None)
        logger.info(
            f"Institution {inst_name} ({inst_id}) trial expired via quota limit "
            f"({new_count}/{quota} docs)."
        )
        if inst_email:
            from app.services.outbox_service import queue_transactional_email
            queue_transactional_email(
                db=db,
                recipient=inst_email,
                subject=f"DDVS Trial Quota Exceeded ({inst_name})",
                body=f"<p>Hello {inst_name},</p><p>Your institution has reached the end of its free trial quota (<strong>{new_count}/{quota}</strong> documents issued). Please select a subscription plan to continue issuing credentials.</p>",
                metadata={"institution_id": str(inst_id), "notice": "trial_quota_exceeded"},
            )



def pause_institution_trial(db: Session, actor: User, institution_id: str) -> Institution:
    """Pause institution trial clock (e.g. awaiting internal government approval)."""
    import uuid
    target_uuid = uuid.UUID(str(institution_id)) if isinstance(institution_id, str) else institution_id
    institution = db.query(Institution).filter(Institution.id == target_uuid).first()
    if not institution:
        raise HTTPException(status_code=404, detail="Institution not found")

    old_status = institution.billing_status
    if institution.billing_status != "trial":
        raise HTTPException(status_code=400, detail="Only active trials can be paused")

    institution.trial_paused = True
    institution.billing_status = "paused"
    institution.trial_paused_at = datetime.now(timezone.utc)

    write_audit_log(
        db,
        action="billing_trial_paused",
        target_type="Institution",
        target_id=str(institution.id),
        actor_user_id=actor.id if actor else None,
        actor_role=actor.role.value if actor and getattr(actor, "role", None) else None,
        metadata={"old_billing_status": old_status, "trial_paused": True},
    )
    db.commit()
    return institution


def resume_institution_trial(db: Session, actor: User, institution_id: str) -> Institution:
    """Resume institution trial clock."""
    import uuid
    target_uuid = uuid.UUID(str(institution_id)) if isinstance(institution_id, str) else institution_id
    institution = db.query(Institution).filter(Institution.id == target_uuid).first()
    if not institution:
        raise HTTPException(status_code=404, detail="Institution not found")

    if not institution.trial_paused:
        raise HTTPException(status_code=400, detail="Trial is not paused")

    institution.trial_paused = False
    institution.billing_status = "trial"

    if institution.trial_paused_at and institution.trial_end_date:
        pause_duration = datetime.now(timezone.utc) - institution.trial_paused_at.replace(tzinfo=timezone.utc)
        institution.trial_end_date = institution.trial_end_date.replace(tzinfo=timezone.utc) + pause_duration
    institution.trial_paused_at = None

    write_audit_log(
        db,
        action="billing_trial_resumed",
        target_type="Institution",
        target_id=str(institution.id),
        actor_user_id=actor.id if actor else None,
        actor_role=actor.role.value if actor and getattr(actor, "role", None) else None,
        metadata={"billing_status": "trial", "trial_paused": False},
    )
    db.commit()
    return institution


def evaluate_all_institution_trials(db: Session) -> dict:
    """Scheduled background evaluation for trial thresholds, dual-condition expiry, and silent trials."""
    if not getattr(settings, "ENABLE_PAYMENT_TRIAL_MODULE", True):
        return {"status": "disabled"}

    now = datetime.now(timezone.utc)
    institutions = db.query(Institution).all()

    evaluated_count = 0
    expired_count = 0
    silent_trials_flagged = 0

    for inst in institutions:
        evaluated_count += 1
        if inst.trial_paused or inst.billing_status == "active_paid":
            continue

        trial_start = _to_utc(inst.trial_start_date)
        trial_end = _to_utc(inst.trial_end_date)

        if not trial_start:
            continue

        days_elapsed = (now - trial_start).days
        quota = inst.trial_doc_quota or DEFAULT_TRIAL_DOC_QUOTA
        used = inst.docs_issued_count or 0

        # Milestone notification stubs (Day 30 & Day 60)
        if days_elapsed in (30, 60):
            logger.info(
                f"[BILLING_NOTIFICATION_STUB] Institution {inst.name} milestone alert: {days_elapsed} days in trial "
                f"({used}/{quota} docs used)."
            )

        # Silent trial check (0 docs issued near day 75+)
        if days_elapsed >= 75 and used == 0:
            silent_trials_flagged += 1
            logger.info(
                f"[BILLING_NOTIFICATION_STUB] Silent trial flagged for manual founder review: Institution {inst.name} "
                f"has issued 0 documents after {days_elapsed} days."
            )

        # Dual condition expiry check
        is_quota_exceeded = used >= quota
        is_date_expired = trial_end is not None and now > trial_end

        if (is_quota_exceeded or is_date_expired) and inst.billing_status == "trial":
            inst.billing_status = "expired"
            inst.paid_status = "invoiced"
            expired_count += 1
            # Q21 fix: commit state AND audit in the same transaction so
            # a process crash between the two cannot leave an uncommitted audit.
            write_audit_log(
                db,
                action="billing_trial_expired",
                target_type="Institution",
                target_id=str(inst.id),
                actor_user_id=None,
                actor_role=None,
                metadata={
                    "reason": "quota_exceeded" if is_quota_exceeded else "date_expired",
                    "docs_used": used,
                    "quota": quota,
                    "days_elapsed": days_elapsed,
                },
            )
            db.commit()


    return {
        "status": "completed",
        "evaluated": evaluated_count,
        "newly_expired": expired_count,
        "silent_trials_flagged": silent_trials_flagged,
    }


def submit_payment_claim(
    db: Session,
    institution: Institution,
    selected_tier: str,
    selected_interval: str,
    momo_reference: str,
    payer_name: str | None = None,
    note: str | None = None,
    actor_user_id: str | None = None,
    actor_role: str | None = None,
) -> Institution:
    """Institution self-reports MoMo payment reference. Transitions paid_status to payment_claimed."""
    if not momo_reference or not momo_reference.strip():
        raise HTTPException(status_code=400, detail="MoMo transaction reference is required")

    institution.selected_tier = selected_tier
    institution.payment_claim_reference = momo_reference.strip()
    institution.payment_claim_payer_name = payer_name.strip() if payer_name else None
    institution.payment_claim_note = note.strip() if note else None
    institution.payment_claim_submitted_at = datetime.now(timezone.utc)
    institution.paid_status = "payment_claimed"
    institution.payment_method = "momo_personal"


    write_audit_log(
        db,
        action="payment_claim_submitted",
        target_type="Institution",
        target_id=str(institution.id),
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        metadata={
            "selected_tier": selected_tier,
            "selected_interval": selected_interval,
            "momo_reference": momo_reference,
            "paid_status": "payment_claimed",
        },
    )
    db.commit()
    return institution


def reject_payment_claim(
    db: Session,
    institution_id: str,
    rejection_reason: str,
    actor: User,
) -> Institution:
    """Superadmin rejects payment claim, returning paid_status to unpaid with rejection reason."""
    import uuid
    target_uuid = uuid.UUID(str(institution_id)) if isinstance(institution_id, str) else institution_id
    institution = db.query(Institution).filter(Institution.id == target_uuid).first()
    if not institution:
        raise HTTPException(status_code=404, detail="Institution not found")

    institution.paid_status = "unpaid"
    institution.payment_rejection_reason = rejection_reason.strip() if rejection_reason else "Payment claim could not be verified."

    write_audit_log(
        db,
        action="payment_claim_rejected",
        target_type="Institution",
        target_id=str(institution.id),
        actor_user_id=actor.id if actor else None,
        actor_role=actor.role.value if actor and getattr(actor, "role", None) else None,
        metadata={
            "rejection_reason": institution.payment_rejection_reason,
            "paid_status": "unpaid",
        },
    )
    db.commit()
    return institution
