"""How many documents an institution may still issue, and the refusal of a batch that does not fit."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

from app.models.enums import InstitutionStatus
from app.models.institution import Institution
from app.services.billing_service import document_allowance, ensure_institution_subscription, get_plan_by_slug, seed_subscription_plans
from app.services.trial_service import check_batch_fits

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _institution(db, **extra):
    seed_subscription_plans(db)
    inst = Institution(
        name="Allowance University", code=f"AL{uuid.uuid4().hex[:4].upper()}", official_email="al@allowance.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW, **extra,
    )
    db.add(inst)
    db.flush()
    return inst


def test_a_trial_shows_what_is_left_and_refuses_a_batch_that_does_not_fit(db):
    inst = _institution(
        db, billing_status="trial", trial_start_date=NOW - timedelta(days=80), trial_end_date=NOW + timedelta(days=10),
        trial_doc_quota=150, docs_issued_count=140,
    )
    allowance = document_allowance(db, inst.id)
    assert allowance["kind"] == "trial"
    assert (allowance["limit"], allowance["used"], allowance["remaining"]) == (150, 140, 10)
    assert allowance["blocked"] is False
    assert allowance["days_left"] in (10, 11)

    check_batch_fits(inst, 10)  # exactly what is left is fine
    with pytest.raises(HTTPException) as refused:
        check_batch_fits(inst, 15)
    assert refused.value.status_code == 403
    assert refused.value.detail["code"] == "BATCH_EXCEEDS_QUOTA"
    assert refused.value.detail["remaining"] == 10 and refused.value.detail["requested"] == 15
    assert "Nothing has been issued" in refused.value.detail["message"]


def test_a_finished_trial_is_blocked_with_a_reason(db):
    inst = _institution(
        db, billing_status="trial", trial_start_date=NOW - timedelta(days=100), trial_end_date=NOW - timedelta(days=10),
        trial_doc_quota=150, docs_issued_count=20,
    )
    allowance = document_allowance(db, inst.id)
    assert allowance["blocked"] is True
    assert "free trial has ended" in allowance["blocked_reason"]


def test_a_paid_plan_counts_against_its_monthly_limit(db):
    inst = _institution(db, billing_status="active_paid", paid_status="paid")
    sub = ensure_institution_subscription(db, inst.id)
    sub.plan_id = get_plan_by_slug(db, "starter").id
    sub.plan = get_plan_by_slug(db, "starter")
    sub.is_comped = False
    sub.current_period_start = NOW
    sub.current_period_end = NOW + timedelta(days=30)
    db.flush()

    allowance = document_allowance(db, inst.id)
    assert allowance["kind"] == "plan"
    assert allowance["limit"] == 150 and allowance["used"] == 0 and allowance["remaining"] == 150
    assert allowance["days_left"] in (29, 30)
    assert allowance["blocked"] is False


def _paid_starter(db, *, period_started_days_ago: int):
    inst = _institution(db, billing_status="active_paid", paid_status="paid")
    sub = ensure_institution_subscription(db, inst.id)
    sub.plan = get_plan_by_slug(db, "starter")
    sub.plan_id = sub.plan.id
    sub.is_comped = False
    sub.current_period_start = NOW - timedelta(days=period_started_days_ago)
    sub.current_period_end = sub.current_period_start + timedelta(days=30)
    db.flush()
    return inst, sub


def _documents(db, inst, count, *, days_ago):
    from app.models.document import Document
    from app.models.enums import DocumentStatus, UserRole
    from app.models.user import User

    actor = User(email=f"a-{uuid.uuid4().hex[:6]}@allowance.test", password_hash="x", role=UserRole.institution_admin,
                 institution_id=inst.id, password_changed_at=NOW)
    db.add(actor)
    db.flush()
    for index in range(count):
        db.add(Document(
            public_document_id=f"AL-{uuid.uuid4().hex[:10]}", institution_id=inst.id, holder_name=f"Holder {index}",
            document_type="CRT", department="Technology", issue_year=2026, status=DocumentStatus.active,
            qr_code_path="p", created_by=actor.id, created_at=NOW - timedelta(days=days_ago),
        ))
    db.flush()


def test_a_paid_plan_counts_from_the_payment_date_not_from_the_first_of_the_month(db):
    inst, sub = _paid_starter(db, period_started_days_ago=10)
    _documents(db, inst, 40, days_ago=20)  # issued before paying (for example during the trial)
    _documents(db, inst, 3, days_ago=5)    # issued since paying

    allowance = document_allowance(db, inst.id)
    assert allowance["used"] == 3, "documents from before the payment must not use up the new allowance"
    assert allowance["remaining"] == 147


def test_the_allowance_does_not_reset_in_the_middle_of_a_paid_period(db):
    # A period that began 25 days ago almost always spans the 1st of a month; documents from before that
    # 1st still count, because they were issued inside the paid period.
    inst, sub = _paid_starter(db, period_started_days_ago=25)
    _documents(db, inst, 100, days_ago=24)
    _documents(db, inst, 2, days_ago=1)
    assert document_allowance(db, inst.id)["used"] == 102


def test_an_early_renewal_does_not_hand_out_a_second_allowance(db):
    inst, sub = _paid_starter(db, period_started_days_ago=20)
    _documents(db, inst, 30, days_ago=10)
    # Paying again before the period ends queues the next period to start when this one ends (in 10 days).
    sub.current_period_start = NOW + timedelta(days=10)
    sub.current_period_end = sub.current_period_start + timedelta(days=30)
    db.flush()
    assert document_allowance(db, inst.id)["used"] == 30


def _renew(db, inst, plan_slug="starter"):
    from app.models.billing import BillingRecord
    from app.models.enums import BillingRecordStatus
    from app.services.billing_service import activate_institution_plan_after_payment

    plan = get_plan_by_slug(db, plan_slug)
    record = BillingRecord(institution_id=inst.id, plan_id=plan.id, amount_cents=0, currency="RWF",
                           status=BillingRecordStatus.pending, description="renewal")
    db.add(record)
    db.flush()
    activate_institution_plan_after_payment(
        db, institution_id=inst.id, plan=plan, billing_record=record, payment_provider="momo_personal",
        provider_reference=f"REF-{uuid.uuid4().hex[:6]}", period_days=30, commit=False,
    )
    return ensure_institution_subscription(db, inst.id)


def test_renewing_early_adds_what_was_left_to_the_new_period_and_keeps_the_unused_days(db):
    inst, sub = _paid_starter(db, period_started_days_ago=10)  # ends in 20 days, 150 a month
    old_end = sub.current_period_end
    _documents(db, inst, 40, days_ago=5)
    assert document_allowance(db, inst.id)["remaining"] == 110

    renewed = _renew(db, inst)
    assert renewed.carried_documents == 110
    assert renewed.current_period_end == old_end + timedelta(days=30), "the 20 unused days are kept, then 30 more"
    allowance = document_allowance(db, inst.id)
    assert (allowance["limit"], allowance["used"], allowance["remaining"]) == (260, 0, 260)  # 150 + 110 left

    # Documents issued in the new period use it up from zero (dated just after the renewal).
    _documents(db, inst, 10, days_ago=-0.01)
    assert document_allowance(db, inst.id)["remaining"] == 250


def test_renewing_after_the_period_ended_carries_nothing(db):
    inst, sub = _paid_starter(db, period_started_days_ago=40)  # ended 10 days ago
    _documents(db, inst, 20, days_ago=35)
    renewed = _renew(db, inst)
    assert renewed.carried_documents == 0
    assert document_allowance(db, inst.id)["remaining"] == 150


def test_changing_to_a_different_plan_carries_nothing(db):
    inst, sub = _paid_starter(db, period_started_days_ago=10)
    renewed = _renew(db, inst, "growth")
    assert renewed.carried_documents == 0
    assert document_allowance(db, inst.id)["limit"] == 350


def test_a_submission_waiting_for_approval_does_not_use_up_the_allowance(db):
    from app.models.document import Document
    from app.models.enums import DocumentStatus

    inst, sub = _paid_starter(db, period_started_days_ago=2)
    _documents(db, inst, 3, days_ago=1)
    first = db.query(Document).filter(Document.institution_id == inst.id).first()
    db.add(Document(
        public_document_id=f"AL-{uuid.uuid4().hex[:10]}", institution_id=inst.id, holder_name="Waiting", document_type="CRT",
        department="Technology", issue_year=2026, status=DocumentStatus.pending_approval, qr_code_path="pending",
        created_by=first.created_by,
    ))
    db.flush()
    assert document_allowance(db, inst.id)["used"] == 3
