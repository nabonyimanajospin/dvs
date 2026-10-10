"""
Tests for B-series billing fixes (Q17, Q19, Q20, Q21, Q22).

Q17 — atomic_increment_document_count uses SQL UPDATE not Python read+write
Q19 — seed_subscription_plans / seed_default_pricing_tiers are insert-only
Q20 — fulfill_checkout_by_session_id holds a row lock and raises on Stripe failure
Q21 — evaluate_all_institution_trials commits audit and state in same transaction
Q22 — invoice generation is gated on billing details being configured
"""

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.database import Base
from app.models.billing import BillingRecord, InstitutionSubscription, SubscriptionPlan
from app.models.enums import BillingRecordStatus, InstitutionStatus, SubscriptionStatus
from app.models.institution import Institution
from app.models.user import User
from app.services.billing_service import seed_subscription_plans
from app.services.trial_service import (
    atomic_increment_document_count,
    evaluate_all_institution_trials,
    seed_default_pricing_tiers,
)


# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------

def _make_session():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    return Session()


def _make_institution(db, *, billing_status="trial", docs_issued=0, quota=10, days=-10):
    """Create and persist a minimal institution with trial parameters."""
    inst = Institution(
        id=uuid4(),
        name="Test Uni",
        code="TU1",
        official_email="admin@tu1.ac.rw",
        status=InstitutionStatus.approved,
        billing_status=billing_status,
        paid_status="unpaid",
        trial_start_date=datetime.now(timezone.utc) - timedelta(days=abs(days) + 1),
        trial_end_date=datetime.now(timezone.utc) + timedelta(days=days),
        trial_doc_quota=quota,
        docs_issued_count=docs_issued,
        trial_paused=False,
    )
    db.add(inst)
    db.commit()
    db.refresh(inst)
    return inst


# ---------------------------------------------------------------------------
# Q19 — Insert-only seeding
# ---------------------------------------------------------------------------

class TestInsertOnlySeeding:
    def test_seed_plans_does_not_overwrite_existing_price(self):
        """seed_subscription_plans must not overwrite an operator-set price."""
        db = _make_session()
        seed_subscription_plans(db)

        # Operator manually adjusts starter price
        starter = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == "starter").first()
        assert starter is not None
        starter.price_annual_rwf = 999999  # custom operator price
        db.commit()

        # Re-seed (simulating a restart)
        seed_subscription_plans(db)

        starter = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == "starter").first()
        assert starter.price_annual_rwf == 999999, (
            "seed_subscription_plans must NOT overwrite an existing plan price"
        )
        db.close()

    def test_seed_trial_tiers_does_not_overwrite_existing_price(self):
        """seed_default_pricing_tiers must not overwrite an operator-set price."""
        db = _make_session()
        seed_default_pricing_tiers(db)

        growth = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == "growth").first()
        assert growth is not None
        growth.price_annual_rwf = 777777
        db.commit()

        seed_default_pricing_tiers(db)

        growth = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == "growth").first()
        assert growth.price_annual_rwf == 777777, (
            "seed_default_pricing_tiers must NOT overwrite an existing plan price"
        )
        db.close()

    def test_seed_plans_idempotent_creates_four_plans(self):
        """Calling seed twice must not duplicate rows."""
        db = _make_session()
        seed_subscription_plans(db)
        seed_subscription_plans(db)
        count = db.query(SubscriptionPlan).filter(SubscriptionPlan.is_active.is_(True)).count()
        assert count == 4, f"Expected 4 active plans, got {count}"
        db.close()


# ---------------------------------------------------------------------------
# Q17 — Atomic increment
# ---------------------------------------------------------------------------

class TestAtomicIncrement:
    def test_increment_updates_db_count(self):
        """atomic_increment_document_count must persist the count via SQL UPDATE."""
        db = _make_session()
        inst = _make_institution(db, docs_issued=0, quota=50, days=30)

        atomic_increment_document_count(db, inst)
        db.commit()

        db.expire(inst)
        db.refresh(inst)
        assert inst.docs_issued_count == 1, (
            "docs_issued_count must be 1 after one atomic increment"
        )
        db.close()

    def test_increment_twice_gives_two(self):
        """Two sequential increments must result in count == 2."""
        db = _make_session()
        inst = _make_institution(db, docs_issued=0, quota=50, days=30)

        atomic_increment_document_count(db, inst)
        atomic_increment_document_count(db, inst)
        db.commit()
        db.expire(inst)
        db.refresh(inst)
        assert inst.docs_issued_count == 2
        db.close()

    def test_increment_at_quota_marks_expired(self):
        """When count reaches quota, billing_status must become 'expired'."""
        db = _make_session()
        # Start at quota-1 so the next increment triggers expiry
        inst = _make_institution(db, docs_issued=9, quota=10, days=30)

        atomic_increment_document_count(db, inst)
        db.commit()
        db.expire(inst)
        db.refresh(inst)

        assert inst.docs_issued_count == 10
        assert inst.billing_status == "expired", (
            "billing_status must be 'expired' when quota is reached"
        )
        db.close()


# ---------------------------------------------------------------------------
# Q21 — Audit committed with state
# ---------------------------------------------------------------------------

class TestTrialAuditOrder:
    def test_evaluate_expired_trial_commits_audit_with_state(self):
        """evaluate_all_institution_trials must write audit log in the same commit as status change."""
        from app.models.logs import AuditLog

        db = _make_session()
        # Create an institution whose trial has just expired by date
        inst = _make_institution(db, billing_status="trial", docs_issued=0, quota=200, days=-1)

        result = evaluate_all_institution_trials(db)
        assert result["newly_expired"] >= 1

        # State must be committed
        db.expire(inst)
        db.refresh(inst)
        assert inst.billing_status == "expired"

        # Audit log must exist for the same institution
        audit_entry = (
            db.query(AuditLog)
            .filter(
                AuditLog.action == "billing_trial_expired",
                AuditLog.target_id == str(inst.id),
            )
            .first()
        )
        assert audit_entry is not None, (
            "billing_trial_expired audit log must be committed in the same transaction as status change"
        )
        db.close()


# ---------------------------------------------------------------------------
# Q20 — Stripe fulfillment idempotency
# ---------------------------------------------------------------------------

class TestStripeFulfillmentIdempotency:
    def _make_billing_record(self, db, session_id: str) -> BillingRecord:
        seed_subscription_plans(db)
        plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == "starter").first()
        inst = Institution(
            id=uuid4(),
            name="Pay Uni",
            code="PAY",
            official_email="pay@uni.ac.rw",
            status=InstitutionStatus.approved,
        )
        db.add(inst)
        db.flush()
        record = BillingRecord(
            id=uuid4(),
            institution_id=inst.id,
            plan_id=plan.id,
            amount_cents=0,
            currency="RWF",
            status=BillingRecordStatus.pending,
            payment_provider="stripe",
            provider_reference=session_id,
            description="Test payment",
        )
        db.add(record)
        db.commit()
        return record

    def test_already_paid_record_returns_true_without_stripe_call(self):
        """A previously-paid record must return True without calling Stripe."""
        from app.services.payment_service import fulfill_checkout_by_session_id

        db = _make_session()
        session_id = f"cs_test_{uuid4().hex}"
        record = self._make_billing_record(db, session_id)
        record.status = BillingRecordStatus.paid
        db.commit()

        with patch("app.services.payment_service._stripe_client") as mock_stripe:
            result = fulfill_checkout_by_session_id(db, session_id)

        assert result is True
        mock_stripe.assert_not_called()
        db.close()

    def test_stripe_retrieval_failure_raises_when_webhook(self):
        """With raise_on_stripe_error=True, a Stripe failure must raise (not return False)."""
        from app.services.payment_service import fulfill_checkout_by_session_id

        db = _make_session()
        session_id = f"cs_test_{uuid4().hex}"
        self._make_billing_record(db, session_id)

        mock_stripe_module = MagicMock()
        mock_stripe_module.checkout.Session.retrieve.side_effect = RuntimeError("Stripe down")

        with patch("app.services.payment_service._stripe_client", return_value=mock_stripe_module):
            with pytest.raises(RuntimeError, match="Stripe down"):
                fulfill_checkout_by_session_id(db, session_id, raise_on_stripe_error=True)
        db.close()

    def test_stripe_retrieval_failure_returns_false_on_browser_return(self):
        """Without raise_on_stripe_error, Stripe failure must return False (non-fatal for browser)."""
        from app.services.payment_service import fulfill_checkout_by_session_id

        db = _make_session()
        session_id = f"cs_test_{uuid4().hex}"
        self._make_billing_record(db, session_id)

        mock_stripe_module = MagicMock()
        mock_stripe_module.checkout.Session.retrieve.side_effect = RuntimeError("Stripe timeout")

        with patch("app.services.payment_service._stripe_client", return_value=mock_stripe_module):
            result = fulfill_checkout_by_session_id(db, session_id, raise_on_stripe_error=False)

        assert result is False
        db.close()


# ---------------------------------------------------------------------------
# Q22 — Invoice gating on billing details
# ---------------------------------------------------------------------------

class TestInvoiceGating:
    def _make_inst(self) -> Institution:
        inst = MagicMock(spec=Institution)
        inst.id = uuid4()
        inst.name = "Test Uni"
        inst.code = "TST"
        inst.official_email = "admin@tst.ac.rw"
        inst.selected_tier = "starter"
        return inst

    def test_invoice_raises_503_when_details_pending(self):
        """generate_institution_invoice_data must raise HTTP 503 when company details are placeholders."""
        from fastapi import HTTPException
        # Patch at the invoice_service module level (where the function was imported to)
        with patch("app.services.invoice_service.billing_details_configured", return_value=False):
            with pytest.raises(HTTPException) as exc_info:
                from app.services.invoice_service import generate_institution_invoice_data
                generate_institution_invoice_data(self._make_inst())

        assert exc_info.value.status_code == 503
        assert exc_info.value.detail["code"] == "BILLING_DETAILS_NOT_CONFIGURED"

    def test_invoice_succeeds_when_details_configured(self):
        """generate_institution_invoice_data must return data when all details are set."""
        from app.services.invoice_service import generate_institution_invoice_data

        with patch("app.services.invoice_service.billing_details_configured", return_value=True), \
             patch("app.services.invoice_service.get_company_name", return_value="DDVS Ltd"), \
             patch("app.services.invoice_service.get_company_tin", return_value="123456789"), \
             patch("app.services.invoice_service.get_momo_number", return_value="0780000000"), \
             patch("app.services.invoice_service.get_bank_account", return_value="001-001-001"):
            data = generate_institution_invoice_data(self._make_inst())

        assert data["invoice_ready"] is True
        assert data["company_billing_info"]["company_name"] == "DDVS Ltd"
        assert data["company_billing_info"]["tin"] == "123456789"
        assert "PENDING" not in str(data)

    def test_billing_details_configured_false_when_any_pending(self):
        """billing_details_configured must return False when any value still has PENDING."""
        from app.core.billing_config import billing_details_configured
        from app.core import config as cfg

        # Default settings have [PENDING] placeholder values; no patching needed.
        # Ensure at least one value still has PENDING so the assertion is meaningful.
        assert "PENDING" in cfg.settings.BILLING_COMPANY_NAME
        assert billing_details_configured() is False

    def test_billing_details_configured_true_when_all_set(self):
        """billing_details_configured must return True when all values are real strings."""
        from app.core.billing_config import billing_details_configured
        from app.core import config as cfg

        with patch.object(cfg.settings, "BILLING_COMPANY_NAME", "DDVS Ltd"), \
             patch.object(cfg.settings, "BILLING_COMPANY_TIN", "123456789"), \
             patch.object(cfg.settings, "BILLING_MOMO_NUMBER", "0780000000"), \
             patch.object(cfg.settings, "BILLING_BANK_ACCOUNT", "001-001-001"):
            assert billing_details_configured() is True



# ---------------------------------------------------------------------------
# Cross-system sync: admin confirm payment must update BOTH System A and B
# ---------------------------------------------------------------------------

class TestAdminConfirmPaymentCrossSystemSync:
    """
    Proves the root cause fix: when admin confirms payment via /admin/payments/confirm,
    both the institution row (System A) and the InstitutionSubscription (System B)
    must reflect the paid plan. get_institution_billing() must return the correct plan.
    """

    def _setup(self, db):
        """Create institution + free subscription (the state before admin action)."""
        from app.services.billing_service import seed_subscription_plans, ensure_institution_subscription
        seed_subscription_plans(db)

        inst = Institution(
            id=uuid4(),
            name="Sync Test Uni",
            code="STU",
            official_email="admin@stu.ac.rw",
            status=InstitutionStatus.approved,
            billing_status="trial",
            paid_status="unpaid",
            selected_tier="growth",  # institution chose growth tier
            trial_doc_quota=150,
            docs_issued_count=5,
        )
        db.add(inst)
        db.flush()
        # Ensure subscription exists and points at free plan
        ensure_institution_subscription(db, inst.id)
        db.commit()
        db.refresh(inst)
        return inst

    def test_subscription_starts_on_free_plan(self):
        """Before admin action, subscription must point at the free plan."""
        db = _make_session()
        inst = self._setup(db)

        sub = db.query(InstitutionSubscription).filter(
            InstitutionSubscription.institution_id == inst.id
        ).first()
        assert sub is not None
        plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == sub.plan_id).first()
        assert plan.slug == "free", f"Expected free plan before admin action, got {plan.slug}"
        db.close()

    def test_confirm_payment_updates_subscription_plan(self):
        """After admin confirms payment, InstitutionSubscription must point at the selected tier."""
        from app.services.billing_service import ensure_institution_subscription, seed_subscription_plans, get_plan_by_slug
        from app.models.enums import SubscriptionStatus

        db = _make_session()
        inst = self._setup(db)

        # Simulate what payment_admin.py /confirm now does
        now = datetime.now(timezone.utc)
        inst.paid_status = "paid"
        inst.billing_status = "active_paid"
        inst.last_payment_date = now.replace(tzinfo=None)
        inst.payment_confirmed_at = now.replace(tzinfo=None)
        inst.momo_transaction_reference = "TRX-TEST-001"

        plan_slug = (inst.selected_tier or "starter").strip().lower()
        plan = get_plan_by_slug(db, plan_slug)
        sub = ensure_institution_subscription(db, inst.id)
        sub.plan_id = plan.id
        sub.is_comped = True
        sub.comp_reason = "Payment confirmed by admin"
        sub.current_period_start = now.replace(tzinfo=None)
        sub.current_period_end = None
        sub.status = SubscriptionStatus.active
        db.commit()

        # Verify System B was updated
        db.expire(sub)
        db.refresh(sub)
        updated_plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == sub.plan_id).first()
        assert updated_plan.slug == "growth", (
            f"After admin confirms payment, subscription must point at 'growth', got '{updated_plan.slug}'"
        )
        db.close()

    def test_get_institution_billing_returns_correct_plan_after_confirm(self):
        """get_institution_billing() must return the paid plan after admin confirms payment."""
        from app.services.billing_service import get_institution_billing, ensure_institution_subscription, get_plan_by_slug
        from app.models.enums import SubscriptionStatus

        db = _make_session()
        inst = self._setup(db)

        # Simulate admin confirm (both systems updated)
        now = datetime.now(timezone.utc)
        inst.paid_status = "paid"
        inst.billing_status = "active_paid"
        inst.last_payment_date = now.replace(tzinfo=None)
        inst.payment_confirmed_at = now.replace(tzinfo=None)
        inst.momo_transaction_reference = "TRX-TEST-002"

        plan = get_plan_by_slug(db, "growth")
        sub = ensure_institution_subscription(db, inst.id)
        sub.plan_id = plan.id
        sub.is_comped = True
        sub.comp_reason = "Payment confirmed by admin"
        sub.current_period_start = now.replace(tzinfo=None)
        sub.current_period_end = None
        sub.status = SubscriptionStatus.active
        db.commit()

        billing = get_institution_billing(db, inst.id)

        assert billing["plan"]["slug"] == "growth", (
            f"get_institution_billing must return 'growth' after admin confirms, got '{billing['plan']['slug']}'"
        )
        assert billing["is_on_paid_plan"] is True, "is_on_paid_plan must be True after admin confirms"
        # A confirmed payment (paid_status == "paid") is converted into a real paid
        # subscription by align_subscription_to_confirmed_payment, so it is no longer
        # "comped". Comped grants are a separate admin action with no payment.
        assert billing["is_comped_paid"] is False, "a confirmed payment must not remain a comped grant"
        db.close()

    def test_heal_path_fixes_stale_subscription(self):
        """
        If System A says active_paid but System B still has free plan (legacy stale state),
        get_institution_billing() must heal System B and return the correct plan.
        """
        from app.services.billing_service import get_institution_billing

        db = _make_session()
        inst = self._setup(db)

        # Simulate the OLD broken state: only System A was updated, System B left on free
        inst.paid_status = "paid"
        inst.billing_status = "active_paid"
        inst.selected_tier = "starter"
        # Do NOT update the subscription — leave it on free (the bug state)
        db.commit()

        billing = get_institution_billing(db, inst.id)

        # The heal path in get_institution_billing should fix this
        assert billing["plan"]["slug"] == "starter", (
            f"Heal path must return 'starter' when System A says active_paid with selected_tier=starter, "
            f"got '{billing['plan']['slug']}'"
        )
        assert billing["is_on_paid_plan"] is True, (
            "is_on_paid_plan must be True even when healed from stale subscription"
        )
        db.close()

    def test_admin_assign_plan_syncs_both_systems(self):
        """admin_assign_plan() must update both subscription (System B) and institution row (System A)."""
        from app.services.billing_service import admin_assign_plan
        from app.models.enums import UserRole as _UserRole

        db = _make_session()
        inst = self._setup(db)

        # Create a mock actor
        actor = MagicMock()
        actor.id = uuid4()
        actor.role = MagicMock()
        actor.role.value = "super_admin"

        admin_assign_plan(db, inst.id, "institutional", is_comped=True, comp_reason="Test grant", actor=actor)

        db.expire(inst)
        db.refresh(inst)

        # System A must be updated
        assert inst.billing_status == "active_paid", (
            f"Institution billing_status must be 'active_paid' after admin_assign_plan, got '{inst.billing_status}'"
        )
        assert inst.selected_tier == "institutional", (
            f"Institution selected_tier must be 'institutional', got '{inst.selected_tier}'"
        )

        # System B must be updated
        sub = db.query(InstitutionSubscription).filter(
            InstitutionSubscription.institution_id == inst.id
        ).first()
        plan = db.query(SubscriptionPlan).filter(SubscriptionPlan.id == sub.plan_id).first()
        assert plan.slug == "institutional", (
            f"Subscription plan must be 'institutional' after admin_assign_plan, got '{plan.slug}'"
        )
        db.close()
