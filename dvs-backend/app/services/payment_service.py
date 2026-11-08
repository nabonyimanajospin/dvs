"""Card payment integration via Stripe Checkout."""

from __future__ import annotations

import logging
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.billing import BillingRecord, SubscriptionPlan
from app.models.enums import BillingRecordStatus
from app.models.institution import Institution
from app.models.user import User

logger = logging.getLogger(__name__)

MANUAL_PAYMENT_METHODS = frozenset({"cash", "bank_transfer", "mobile_money"})


def billing_charges_enabled() -> bool:
    return bool(settings.BILLING_CHARGES_ENABLED)


def card_payments_configured() -> bool:
    """True when live card charging is enabled and Stripe secret key is set."""
    return bool(settings.BILLING_CHARGES_ENABLED and settings.STRIPE_SECRET_KEY.strip())


def payment_public_config() -> dict:
    charges = billing_charges_enabled()
    card_ready = card_payments_configured()
    methods: list[str] = []
    if card_ready:
        methods.append("card")
    def configured(value: str | None) -> str | None:
        value = (value or "").strip()
        return value if value and "PENDING" not in value.upper() else None

    manual_instructions = configured(settings.BILLING_MANUAL_PAYMENT_INSTRUCTIONS) or ""
    recipient = configured(settings.BILLING_COMPANY_NAME)
    number = configured(settings.BILLING_MOMO_NUMBER)
    account = configured(settings.BILLING_BANK_ACCOUNT)
    manual_ready = charges and bool(manual_instructions or (recipient and (number or account)))
    if manual_ready:
        methods.extend(sorted(MANUAL_PAYMENT_METHODS))

    return {
        "billing_charges_enabled": charges,
        "card_payments_ready": card_ready,
        "manual_payments_ready": manual_ready,
        "payment_provider": "stripe" if card_ready else None,
        "publishable_key": settings.STRIPE_PUBLISHABLE_KEY if card_ready else None,
        "accepted_methods": methods,
        "manual_payment_instructions": manual_instructions,
        "manual_payment_recipient": recipient,
        "manual_payment_number": number,
        "manual_payment_bank_account": account,
    }


def _stripe_client():
    try:
        import stripe
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail="Payment provider is not installed. Contact DDVS support.",
        ) from exc
    stripe.api_key = settings.STRIPE_SECRET_KEY
    return stripe


def _frontend_base() -> str:
    return settings.VERIFY_BASE_URL.rsplit("/verify", 1)[0].rstrip("/")


def create_card_checkout(
    db: Session,
    *,
    institution_id: UUID,
    plan: SubscriptionPlan,
    institution: Institution,
    actor: User,
) -> dict:
    """Create a Stripe Checkout session and pending billing record."""
    from app.services.billing_service import (
        _compute_period_end,
        _now,
        plan_payment_terms,
    )

    amount, _ = plan_payment_terms(plan)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="This plan does not require payment")

    stripe = _stripe_client()
    now = _now()
    period_end = _compute_period_end(now, plan, is_comped=False)

    record = BillingRecord(
        institution_id=institution_id,
        plan_id=plan.id,
        amount_cents=amount,
        currency=plan.currency,
        status=BillingRecordStatus.pending,
        description=f"{plan.name} plan — card payment",
        period_start=now,
        period_end=period_end,
        payment_provider="stripe",
    )
    db.add(record)
    db.flush()

    success_url = (
        f"{_frontend_base()}/dashboard/billing?payment=success&session_id={{CHECKOUT_SESSION_ID}}"
    )
    cancel_url = f"{_frontend_base()}/dashboard/billing?payment=cancelled"

    try:
        session = stripe.checkout.Session.create(
            mode="payment",
            customer_email=institution.official_email,
            client_reference_id=str(institution_id),
            line_items=[
                {
                    "price_data": {
                        "currency": plan.currency.lower(),
                        "unit_amount": amount,
                        "product_data": {
                            "name": f"DDVS {plan.name}",
                            "description": plan.description[:200] if plan.description else f"{plan.name} subscription",
                        },
                    },
                    "quantity": 1,
                }
            ],
            metadata={
                "institution_id": str(institution_id),
                "plan_slug": plan.slug,
                "billing_record_id": str(record.id),
                "initiated_by": actor.email,
            },
            success_url=success_url,
            cancel_url=cancel_url,
        )
    except Exception as exc:
        db.rollback()
        logger.exception("Stripe checkout session creation failed")
        raise HTTPException(status_code=502, detail="Could not start card payment. Try again or contact support.") from exc

    record.provider_reference = session.id
    db.commit()

    return {
        "mode": "card",
        "checkout_url": session.url,
        "session_id": session.id,
        "billing_record_id": str(record.id),
    }


def fulfill_checkout_by_session_id(
    db: Session,
    session_id: str,
    *,
    raise_on_stripe_error: bool = False,
    institution_id: UUID | None = None,
) -> bool:
    """
    Mark payment complete and activate subscription.

    Idempotent — safe for webhook + browser return.

    Q20 fix:
    - Uses SELECT ... FOR UPDATE on the BillingRecord so concurrent webhook
      deliveries and browser return callbacks cannot both proceed past the
      status check simultaneously.
    - When called from a webhook (raise_on_stripe_error=True), raises on
      Stripe retrieval failure so the webhook handler returns non-2xx and
      Stripe retries.  Browser-return callers get False (non-fatal).
    """
    from app.services.billing_service import activate_institution_plan_after_payment

    # Row-level lock: prevents double-fulfillment under concurrent delivery
    record = (
        db.query(BillingRecord)
        .filter(
            BillingRecord.provider_reference == session_id,
            BillingRecord.payment_provider == "stripe",
        )
        .with_for_update()
        .first()
    )
    if not record:
        logger.warning("No billing record for Stripe session %s", session_id)
        return False
    if institution_id is not None and record.institution_id != institution_id:
        raise HTTPException(status_code=404, detail="Checkout session not found")

    # Idempotency gate — already fulfilled
    if record.status == BillingRecordStatus.paid:
        return True

    stripe = _stripe_client()
    try:
        session = stripe.checkout.Session.retrieve(session_id)
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        logger.exception("Failed to retrieve Stripe session %s", session_id)
        if raise_on_stripe_error:
            raise  # Let webhook handler return non-2xx so Stripe retries
        return False

    if session.payment_status != "paid":
        return False

    if (
        getattr(session, "amount_total", None) != record.amount_cents
        or (getattr(session, "currency", "") or "").upper() != record.currency.upper()
        or getattr(session, "client_reference_id", None) != str(record.institution_id)
    ):
        raise HTTPException(status_code=409, detail="Checkout details do not match the recorded payment")

    plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == record.plan_id).first()
    if not plan:
        return False

    activate_institution_plan_after_payment(
        db,
        institution_id=record.institution_id,
        plan=plan,
        billing_record=record,
        payment_provider="stripe",
        provider_reference=session_id,
        stripe_customer_id=getattr(session, "customer", None),
    )
    return True


def handle_stripe_webhook(db: Session, payload: bytes, signature: str | None) -> dict:
    if not settings.STRIPE_WEBHOOK_SECRET:
        raise HTTPException(status_code=503, detail="Stripe webhook is not configured")

    stripe = _stripe_client()
    try:
        event = stripe.Webhook.construct_event(payload, signature or "", settings.STRIPE_WEBHOOK_SECRET)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid webhook payload") from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid webhook signature") from exc

    handled = False
    if event.type in {"checkout.session.completed", "checkout.session.async_payment_succeeded"}:
        session = event.data.object
        session_id = getattr(session, "id", None)
        if session_id:
            handled = fulfill_checkout_by_session_id(db, session_id, raise_on_stripe_error=True)
    elif event.type == "checkout.session.expired":
        session = event.data.object
        session_id = getattr(session, "id", None)
        if session_id:
            record = (
                db.query(BillingRecord)
                .filter(BillingRecord.provider_reference == session_id, BillingRecord.payment_provider == "stripe")
                .with_for_update()
                .first()
            )
            if record and record.status == BillingRecordStatus.pending:
                record.status = BillingRecordStatus.failed
                record.description = (record.description or "") + " — checkout expired"
                db.commit()
            handled = True

    return {"received": True, "handled": handled, "type": event.type}


def mark_checkout_cancelled(db: Session, session_id: str) -> None:
    record = (
        db.query(BillingRecord)
        .filter(
            BillingRecord.provider_reference == session_id,
            BillingRecord.status == BillingRecordStatus.pending,
        )
        .first()
    )
    if record:
        record.status = BillingRecordStatus.failed
        record.description = (record.description or "") + " — cancelled by user"
        db.commit()


def payment_setup_status() -> dict:
    """What is still needed before institutions can be shown how to pay. For the platform administrator.

    Institutions see only "payment instructions are not available yet"; the administrator sees exactly which
    server settings are missing, so the problem can be fixed instead of guessed at.
    """

    def real(value: str | None) -> bool:
        value = (value or "").strip()
        return bool(value) and "PENDING" not in value.upper()

    missing: list[dict] = []
    if not billing_charges_enabled():
        missing.append({"setting": "BILLING_CHARGES_ENABLED", "what": "Turn charging on (set it to true)."})
    if not real(settings.BILLING_COMPANY_NAME):
        missing.append({"setting": "BILLING_COMPANY_NAME", "what": "The name that receives the payment."})
    if not (real(settings.BILLING_MOMO_NUMBER) or real(settings.BILLING_BANK_ACCOUNT)):
        missing.append({"setting": "BILLING_MOMO_NUMBER or BILLING_BANK_ACCOUNT", "what": "A mobile-money number or a bank account to pay into."})
    if not real(settings.BILLING_COMPANY_TIN):
        missing.append({"setting": "BILLING_COMPANY_TIN", "what": "The company tax number, printed on invoices (invoices stay off until it is set)."})
    # Card payment is optional: MoMo and bank transfer work without it. The code is complete (Stripe Checkout, the
    # signed webhook, and activation of the 30 days when the payment succeeds); only these settings are needed.
    card_missing: list[dict] = []
    if not billing_charges_enabled():
        card_missing.append({"setting": "BILLING_CHARGES_ENABLED", "what": "Turn charging on (set it to true)."})
    if not real(settings.STRIPE_SECRET_KEY):
        card_missing.append({"setting": "STRIPE_SECRET_KEY", "what": "The secret key from the Stripe dashboard (Developers, API keys)."})
    if not real(settings.STRIPE_PUBLISHABLE_KEY):
        card_missing.append({"setting": "STRIPE_PUBLISHABLE_KEY", "what": "The publishable key from the same page."})
    if not real(settings.STRIPE_WEBHOOK_SECRET):
        card_missing.append({
            "setting": "STRIPE_WEBHOOK_SECRET",
            "what": "Add a webhook endpoint in Stripe pointing to https://<your domain>/api/v1/webhooks/stripe "
                    "(events: checkout.session.completed, checkout.session.async_payment_succeeded, "
                    "checkout.session.expired) and copy its signing secret.",
        })
    manual_instructions_ready = payment_public_config()["manual_payments_ready"]
    return {
        "manual_payments_ready": manual_instructions_ready,
        "card_payments_ready": card_payments_configured() and real(settings.STRIPE_WEBHOOK_SECRET),
        "invoices_ready": real(settings.BILLING_COMPANY_NAME) and real(settings.BILLING_COMPANY_TIN),
        "missing": missing,
        "card_missing": card_missing,
    }
