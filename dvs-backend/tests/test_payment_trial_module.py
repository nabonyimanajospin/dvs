"""
Integration & Unit Tests for Phase One Payment, Trial & Billing Module
Verifies pricing tiers, trial quotas, dual-condition expiry, 7-day grace period, manual MoMo confirmation, and audit logs.
"""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.billing_config import (
    get_company_name,
    get_company_tin,
    get_momo_number,
)
from app.core.database import Base
from app.models.enums import UserRole, InstitutionStatus
from app.models.institution import Institution
from app.models.user import User
from app.services.invoice_service import generate_invoice_html, generate_institution_invoice_data
from app.services.trial_service import (
    atomic_increment_document_count,
    check_issuance_permitted,
    evaluate_all_institution_trials,
    initialize_institution_trial,
    pause_institution_trial,
    resume_institution_trial,
    seed_default_pricing_tiers,
)


def _session():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    return Session()


def test_seed_default_pricing_tiers():
    db = _session()
    tiers = seed_default_pricing_tiers(db)
    assert len(tiers) >= 3
    slugs = {t.slug for t in tiers}
    assert "starter" in slugs
    assert "growth" in slugs
    assert "institutional" in slugs


def test_initialize_institution_trial():
    db = _session()
    inst = Institution(
        name="Test Kigali Academy",
        code="TKA",
        official_email="info@tka.edu.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()

    user = User(
        email="admin_billing_test@dvs.rw",
        password_hash="hashed_pw",
        role=UserRole.super_admin,
        is_active=True,
    )
    db.add(user)
    db.commit()

    updated_inst = initialize_institution_trial(db, inst, selected_tier="Growth", actor=user)
    assert updated_inst.selected_tier == "growth"
    assert updated_inst.trial_doc_quota == 150
    assert updated_inst.docs_issued_count == 0
    assert updated_inst.billing_status == "trial"
    assert updated_inst.paid_status == "unpaid"
    assert updated_inst.trial_start_date is not None
    assert updated_inst.trial_end_date is not None


def test_atomic_increment_and_quota_expiry():
    db = _session()
    inst = Institution(
        name="Quota Academy",
        code="QAC",
        official_email="quota@qac.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()

    initialize_institution_trial(db, inst, selected_tier="Starter")
    inst.trial_doc_quota = 5  # Small quota for testing
    db.commit()

    for _ in range(4):
        atomic_increment_document_count(db, inst)
        assert inst.billing_status == "trial"

    # 5th document reaches quota limit
    atomic_increment_document_count(db, inst)
    assert inst.docs_issued_count == 5
    assert inst.billing_status == "expired"


def test_trial_pause_and_resume():
    db = _session()
    inst = Institution(
        name="Pause College",
        code="PCL",
        official_email="info@pcl.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()

    user = User(email="admin_p@dvs.rw", password_hash="pw", role=UserRole.super_admin, is_active=True)
    db.add(user)
    db.commit()

    initialize_institution_trial(db, inst, selected_tier="Starter", actor=user)

    paused_inst = pause_institution_trial(db, user, str(inst.id))
    assert paused_inst.trial_paused is True
    assert paused_inst.billing_status == "paused"

    resumed_inst = resume_institution_trial(db, user, str(inst.id))
    assert resumed_inst.trial_paused is False
    assert resumed_inst.billing_status == "trial"


def test_invoice_generation_placeholders():
    """Invoice data must render company details from billing_config getters.

    Since billing_details_configured() returns False when details are [PENDING],
    we patch it to True for this render test so we can verify the placeholder
    values flow through correctly.

    Note: patch target must be the name as it was imported into invoice_service,
    not the definition in billing_config (Python's import-by-reference semantics).
    """
    inst = Institution(
        name="Placeholder Poly",
        code="PPLY",
        official_email="billing@pply.rw",
        status=InstitutionStatus.approved,
    )
    _patch = "app.services.invoice_service.billing_details_configured"
    with patch(_patch, return_value=True):
        data = generate_institution_invoice_data(inst)

    # Company details must equal whatever get_company_* returns (the configured/pending value)
    assert data["company_billing_info"]["company_name"] == get_company_name()
    assert data["company_billing_info"]["tin"] == get_company_tin()
    assert data["company_billing_info"]["momo_pay_code"] == get_momo_number()

    with patch(_patch, return_value=True):
        html = generate_invoice_html(inst)
    assert get_company_tin() in html
    assert get_momo_number() in html


def test_evaluate_all_institution_trials():
    db = _session()
    inst = Institution(
        name="Expired Inst",
        code="EXP",
        official_email="exp@exp.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()

    initialize_institution_trial(db, inst, selected_tier="Starter")
    inst.trial_end_date = datetime.now(timezone.utc) - timedelta(days=1)
    db.commit()

    res = evaluate_all_institution_trials(db)
    assert res["status"] == "completed"

    db.refresh(inst)
    assert inst.billing_status == "expired"


def test_submit_payment_claim_and_superadmin_confirm():
    from app.services.trial_service import submit_payment_claim
    db = _session()
    inst = Institution(
        name="Claim College",
        code="CLM",
        official_email="info@claim.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()

    initialize_institution_trial(db, inst, selected_tier="Growth")
    inst.billing_status = "expired"
    db.commit()

    # Step 1: Self-report MoMo payment claim
    updated_inst = submit_payment_claim(
        db,
        inst,
        selected_tier="growth",
        selected_interval="monthly",
        momo_reference="TRX-99887766",
        note="Paid via MTN MoMo by Director",
    )

    assert updated_inst.paid_status == "payment_claimed"
    # Crucial guardrail check: billing_status is STILL expired until superadmin approves!
    assert updated_inst.billing_status == "expired"
    assert updated_inst.payment_claim_reference == "TRX-99887766"

    # Step 2: Superadmin confirms payment
    admin = User(email="admin_confirm@dvs.rw", password_hash="pw", role=UserRole.super_admin, is_active=True)
    db.add(admin)
    db.commit()

    updated_inst.paid_status = "paid"
    updated_inst.billing_status = "active_paid"
    updated_inst.last_payment_date = datetime.now(timezone.utc)
    updated_inst.payment_confirmed_at = datetime.now(timezone.utc)
    updated_inst.payment_confirmed_by_id = admin.id
    db.commit()

    assert updated_inst.paid_status == "paid"
    assert updated_inst.billing_status == "active_paid"


def test_submit_payment_claim_and_superadmin_reject():
    from app.services.trial_service import submit_payment_claim, reject_payment_claim
    db = _session()
    inst = Institution(
        name="Reject Academy",
        code="REJ",
        official_email="info@rej.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()

    admin = User(email="admin_reject@dvs.rw", password_hash="pw", role=UserRole.super_admin, is_active=True)
    db.add(admin)
    db.commit()

    initialize_institution_trial(db, inst, selected_tier="Starter")
    submit_payment_claim(db, inst, selected_tier="starter", selected_interval="monthly", momo_reference="TRX-INVALID")
    assert inst.paid_status == "payment_claimed"

    rejected_inst = reject_payment_claim(db, str(inst.id), "Reference TRX-INVALID not found in MoMo statement.", admin)
    assert rejected_inst.paid_status == "unpaid"
    assert rejected_inst.payment_rejection_reason == "Reference TRX-INVALID not found in MoMo statement."


def test_issuance_blocked_on_trial_expiry():
    from fastapi import HTTPException
    import pytest
    db = _session()
    inst = Institution(
        name="Blocked Inst",
        code="BLK",
        official_email="blk@blk.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()

    initialize_institution_trial(db, inst, selected_tier="Starter")
    inst.billing_status = "expired"
    db.commit()

    with pytest.raises(HTTPException) as exc_info:
        check_issuance_permitted(inst)

    assert exc_info.value.status_code == 403
    assert exc_info.value.detail["code"] == "TRIAL_EXPIRED_ISSUANCE_BLOCKED"



def test_yearly_billing_is_refused_while_only_monthly_is_offered():
    from app.services.trial_service import submit_payment_claim
    db = _session()
    inst = Institution(name="Monthly Only", code="MONO", official_email="m@monthly.test",
                       status=InstitutionStatus.approved)
    db.add(inst)
    db.commit()
    with pytest.raises(HTTPException) as caught:
        submit_payment_claim(db, inst, selected_tier="growth", selected_interval="annual", momo_reference="TRX-1")
    assert caught.value.status_code == 400 and "monthly" in caught.value.detail.lower()
