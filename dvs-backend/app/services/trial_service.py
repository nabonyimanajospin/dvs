"""
DDVS Phase One Trial & Billing Service
Handles trial lifecycle, quota tracking, atomic increments, notification stubs, and audit logging.
"""

import logging
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core.billing_config import (
    DEFAULT_TRIAL_DAYS,
    DEFAULT_TRIAL_DOC_QUOTA,
)
from app.core.config import settings
from app.models.billing import SubscriptionPlan
from app.models.institution import Institution
from app.models.user import User
from app.services.audit import write_audit_log

logger = logging.getLogger("ddvs.trial_service")


def seed_default_pricing_tiers(db: Session) -> list[SubscriptionPlan]:
    """Use one catalog so startup order cannot change prices or quota units."""
    from app.services.billing_service import seed_subscription_plans
    seed_subscription_plans(db)
    return db.query(SubscriptionPlan).filter(SubscriptionPlan.is_active.is_(True)).all()


def initialize_institution_trial(
    db: Session,
    institution: Institution,
    selected_tier: str,
    actor: User | None = None,
) -> Institution:
    """Initialize trial parameters upon institution onboarding acknowledgment."""
    if institution.trial_start_date is not None:
        return institution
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
    if (trial_end is None and docs_issued == 0 and not getattr(institution, "trial_start_date", None)
            and getattr(institution, "billing_status", "trial") == "trial"):
        return

    is_quota_exceeded = docs_issued >= quota
    is_date_expired = trial_end is not None and now >= trial_end
    is_billing_expired = getattr(institution, "billing_status", "trial") == "expired"

    if is_quota_exceeded or is_date_expired or is_billing_expired:
        if hasattr(institution, "billing_status") and getattr(institution, "billing_status", "trial") == "trial":
            institution.billing_status = "expired"
        raise HTTPException(
            status_code=403,
            detail={
                "code": "TRIAL_EXPIRED_ISSUANCE_BLOCKED",
                "message": "You've reached the end of your free trial. Choose a plan to keep issuing documents.",
                "docs_issued_count": docs_issued,
                "trial_doc_quota": quota,
            },
        )



def check_batch_fits(institution: Institution, count: int) -> None:
    """Refuse a whole batch up front if it cannot fit in the remaining trial quota.

    Without this a batch would save the first documents and fail on the one that crosses
    the limit, leaving the institution with a half-finished batch.
    """
    check_issuance_permitted(institution)
    if not getattr(settings, "ENABLE_PAYMENT_TRIAL_MODULE", True):
        return
    if getattr(institution, "billing_status", "trial") == "active_paid":
        return
    if getattr(institution, "trial_end_date", None) is None and not getattr(institution, "trial_start_date", None):
        return  # trial never initialised (legacy data): same exemption as check_issuance_permitted
    quota = getattr(institution, "trial_doc_quota", DEFAULT_TRIAL_DOC_QUOTA) or DEFAULT_TRIAL_DOC_QUOTA
    used = getattr(institution, "docs_issued_count", 0) or 0
    remaining = max(quota - used, 0)
    if count > remaining:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "BATCH_EXCEEDS_QUOTA",
                "message": (
                    f"This batch has {count} documents but your trial has {remaining} left "
                    f"({used} of {quota} used). Remove some documents or choose a plan, then try again. "
                    "Nothing has been issued."
                ),
                "docs_issued_count": used,
                "trial_doc_quota": quota,
                "remaining": remaining,
                "requested": count,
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
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    result = db.execute(
        update(Institution)
        .where(
            Institution.id == institution.id,
            Institution.trial_paused.is_(False),
            (Institution.billing_status == "active_paid") | (
                (Institution.billing_status == "trial")
                & (Institution.docs_issued_count < Institution.trial_doc_quota)
                & ((Institution.trial_end_date.is_(None)) | (Institution.trial_end_date > now))
            ),
        )
        .values(docs_issued_count=Institution.docs_issued_count + 1)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount == 0:
        db.refresh(institution)
        check_issuance_permitted(institution)
        raise HTTPException(status_code=402, detail="Document issuance is unavailable for this billing state")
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

    if new_count == max(1, int(quota * 0.8)) and institution.billing_status == "trial":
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
    """Expire trials and queue durable, deduplicated milestone notifications."""
    if not getattr(settings, "ENABLE_PAYMENT_TRIAL_MODULE", True):
        return {"status": "disabled"}
    from hashlib import sha256
    from html import escape

    from app.models.support import SubscriptionReminderLog
    from app.services.outbox_service import queue_transactional_email

    now = datetime.now(timezone.utc)
    institutions = db.query(Institution).filter(
        Institution.billing_status == "trial", Institution.trial_paused.is_(False),
    ).with_for_update(skip_locked=True).all()
    expired_count = 0
    silent_trials_flagged = 0
    for inst in institutions:
        trial_start = _to_utc(inst.trial_start_date)
        trial_end = _to_utc(inst.trial_end_date)
        if trial_start is None:
            continue
        days_elapsed = (now - trial_start).days
        quota = inst.trial_doc_quota if inst.trial_doc_quota is not None else DEFAULT_TRIAL_DOC_QUOTA
        used = inst.docs_issued_count or 0
        quota_exceeded = used >= quota
        expired = quota_exceeded or (trial_end is not None and now >= trial_end)
        silent = days_elapsed >= 75 and used == 0
        notice = "expired" if expired else "silent" if silent else "d60" if days_elapsed >= 60 else "d30" if days_elapsed >= 30 else None
        if notice:
            key = "t" + sha256(trial_start.isoformat().encode()).hexdigest()[:10] + ":" + notice
            sent = db.query(SubscriptionReminderLog).filter(
                SubscriptionReminderLog.institution_id == inst.id,
                SubscriptionReminderLog.reminder_key == key,
            ).first()
            if not sent:
                subject = "DDVS trial expired" if expired else "DDVS trial progress"
                message = "Your free trial has ended. Choose a plan in Billing to keep issuing documents." if expired else (
                    "You have not issued a document yet. Contact support if you need help getting started." if silent else
                    f"You have used {used} of {quota} trial documents. Review your trial and available plans in Billing."
                )
                queue_transactional_email(db, inst.official_email, subject,
                    f"<p>Hello {escape(inst.name)},</p><p>{message}</p>",
                    {"institution_id": str(inst.id), "notice": f"trial_{notice}"})
                db.add(SubscriptionReminderLog(institution_id=inst.id, reminder_key=key))
                if silent:
                    silent_trials_flagged += 1
        if expired:
            inst.billing_status = "expired"
            # A pending claim remains reviewable when the trial expires.
            expired_count += 1
            write_audit_log(db, action="billing_trial_expired", target_type="Institution",
                target_id=str(inst.id), actor_user_id=None, actor_role=None,
                metadata={"reason": "quota_exceeded" if quota_exceeded else "date_expired",
                    "docs_used": used, "quota": quota, "days_elapsed": days_elapsed})
    db.commit()
    return {"status": "completed", "evaluated": len(institutions),
        "newly_expired": expired_count, "silent_trials_flagged": silent_trials_flagged}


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

    from app.services.billing_service import (
        _validate_paid_plan_slug,
        seed_subscription_plans,
    )
    if selected_interval != "monthly":
        # Yearly billing is switched off for now: one clear rule (a monthly allowance) is easier to run.
        raise HTTPException(status_code=400, detail="Only monthly billing is available right now.")
    if len(momo_reference.strip()) > 100:
        raise HTTPException(status_code=400, detail="Payment reference is too long")
    seed_subscription_plans(db)
    plan = _validate_paid_plan_slug(db, selected_tier)
    institution = db.query(Institution).filter(Institution.id == institution.id).with_for_update().one()
    if institution.paid_status == "payment_claimed":
        if (institution.payment_claim_reference == momo_reference.strip()
                and institution.selected_tier == plan.slug
                and institution.payment_claim_interval == selected_interval):
            return institution
        raise HTTPException(status_code=409, detail="A payment claim is already awaiting review")
    institution.selected_tier = plan.slug
    institution.payment_claim_interval = selected_interval
    institution.payment_rejection_reason = None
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
    institution = db.query(Institution).filter(Institution.id == target_uuid).with_for_update().first()
    if not institution:
        raise HTTPException(status_code=404, detail="Institution not found")

    if institution.paid_status != "payment_claimed":
        raise HTTPException(status_code=409, detail="There is no payment claim awaiting review")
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
