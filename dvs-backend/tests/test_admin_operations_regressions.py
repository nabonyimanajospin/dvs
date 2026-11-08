"""Persisted-state regressions for admin recovery, notices and manual billing."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.deps import get_current_user, require_active_institution_user
from app.api.v1.endpoints.admin_operations import router
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import verify_password
from app.models.announcement import Announcement
from app.models.billing import BillingRecord, InstitutionSubscription
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.refresh_session import RefreshSession
from app.models.support import PasswordResetToken
from app.models.user import User
from app.schemas.admin_operations import AnnouncementCreate
from app.services.admin_action_service import reset_institution_user_password
from app.services.announcement_service import list_announcements, publish_announcement, withdraw_announcement
from app.services.billing_service import confirm_institution_payment_claim, get_institution_billing, seed_subscription_plans
from app.services.support_view_service import build_support_view


@pytest.fixture
def state(monkeypatch):
    monkeypatch.setattr(settings, "BILLING_CHARGES_ENABLED", True)
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        inst = Institution(name="Regression College", code="REG", official_email="office@reg.test",
                           status=InstitutionStatus.approved, terms_agreed_at=datetime.now(timezone.utc),
                           selected_tier="starter", payment_claim_interval="monthly", paid_status="payment_claimed")
        admin = User(email="admin@reg.test", role=UserRole.super_admin, password_hash="old")
        staff = User(email="staff@reg.test", role=UserRole.institution_admin, institution=inst, password_hash="old")
        db.add_all([inst, admin, staff]); db.commit()
        yield db, inst, admin, staff
    engine.dispose()


def test_reset_invalidates_sessions_and_pending_reset_links(state):
    db, inst, admin, staff = state
    expires = datetime.now(timezone.utc) + timedelta(days=1)
    session = RefreshSession(user_id=staff.id, family_id=uuid4(), expires_at=expires)
    reset = PasswordResetToken(user_id=staff.id, token_hash="old-reset", expires_at=expires)
    db.add_all([session, reset]); db.commit()
    reset_institution_user_password(db, admin, staff.id, "Temporary-123!")
    db.refresh(session); db.refresh(reset)
    assert staff.must_change_password is True
    assert staff.password_changed_at is not None
    assert verify_password("Temporary-123!", staff.password_hash)
    assert session.revoked_at is not None and reset.used_at is not None
    assert db.query(AuditLog).filter_by(action="admin.user.password_reset").count() == 1
    with pytest.raises(HTTPException) as denied:
        require_active_institution_user(staff, db)
    assert denied.value.status_code == 403


def test_reset_cannot_target_superadmin(state):
    db, inst, admin, staff = state
    with pytest.raises(HTTPException):
        reset_institution_user_password(db, admin, admin.id, "Temporary-123!")
    assert admin.password_hash == "old"


def test_reset_audit_failure_rolls_back_password(state, monkeypatch):
    db, inst, admin, staff = state
    import app.services.admin_action_service as service
    def fail(*args, **kwargs):
        raise RuntimeError("audit unavailable")
    monkeypatch.setattr(service, "write_audit_log", fail)
    with pytest.raises(RuntimeError):
        reset_institution_user_password(db, admin, staff.id, "Temporary-123!")
    db.rollback(); db.refresh(staff)
    assert staff.password_hash == "old"
    assert not staff.must_change_password


def test_announcements_hide_expired_and_withdrawn_records_and_preserve_history(state):
    db, inst, admin, staff = state
    visible = publish_announcement(db, AnnouncementCreate(title="Scheduled update", body="Maintenance starts on Saturday."), admin)
    old = Announcement(title="Expired notice", body="Historical notice", created_by=admin.id,
                       expires_at=datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1))
    db.add(old); db.commit()
    assert [row["id"] for row in list_announcements(db)["items"]] == [visible["id"]]
    from uuid import UUID
    withdraw_announcement(db, UUID(visible["id"]), admin)
    withdraw_announcement(db, UUID(visible["id"]), admin)
    assert list_announcements(db)["total"] == 0
    assert list_announcements(db, include_inactive=True)["total"] == 2
    assert db.query(AuditLog).filter_by(action="announcement.withdrawn").count() == 1


def test_expired_announcement_is_rejected_without_publishing(state):
    db, inst, admin, staff = state
    with pytest.raises(HTTPException):
        publish_announcement(db, AnnouncementCreate(title="Expired notice", body="Do not publish this message.",
                             expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)), admin)
    assert db.query(Announcement).count() == 0


def test_announcement_http_permissions_and_trim_validation(state):
    db, inst, admin, staff = state
    app = FastAPI()
    app.include_router(router, prefix="/api/v1")
    @app.middleware("http")
    async def request_id(request, call_next):
        request.state.request_id = "regression"
        return await call_next(request)
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: staff
    client = TestClient(app)
    assert client.post("/api/v1/admin/announcements", json={"title": "Notice", "body": "A platform announcement"}).status_code == 403
    assert client.get("/api/v1/institutions/announcements").status_code == 200
    app.dependency_overrides[get_current_user] = lambda: admin
    assert client.post("/api/v1/admin/announcements", json={"title": "   ", "body": "         "}).status_code == 422
    assert client.post("/api/v1/admin/announcements", json={"title": "Notice", "body": "A platform announcement"}).status_code == 201


def test_support_view_does_not_change_expired_trial_or_identity(state):
    db, inst, admin, staff = state
    inst.trial_start_date = datetime.now(timezone.utc) - timedelta(days=100)
    inst.trial_end_date = datetime.now(timezone.utc) - timedelta(days=10)
    inst.billing_status = "trial"
    db.commit()
    snapshot = build_support_view(db, inst.id, actor=admin, reason="Investigate issuance failure")
    db.refresh(inst)
    assert snapshot["read_only"] and snapshot["blockers"]
    assert inst.billing_status == "trial"
    assert admin.institution_id is None and admin.role == UserRole.super_admin
    assert db.query(AuditLog).filter_by(action="admin.support_view_opened").count() == 1


def test_manual_payment_records_finite_monthly_period_and_is_idempotent(state):
    db, inst, admin, staff = state
    seed_subscription_plans(db)
    confirm_institution_payment_claim(db, inst.id, "MOMO-123", "momo_personal", actor=admin)
    sub = db.query(InstitutionSubscription).filter_by(institution_id=inst.id).one()
    assert not sub.is_comped
    assert (sub.current_period_end - sub.current_period_start).days == 30
    assert inst.billing_status == "active_paid" and inst.paid_status == "paid"
    row = db.query(BillingRecord).filter_by(institution_id=inst.id).one()
    assert row.currency == "RWF" and row.amount_cents == 15000
    original_end = sub.current_period_end
    confirm_institution_payment_claim(db, inst.id, "MOMO-123", "momo_personal", actor=admin)
    db.refresh(sub)
    assert db.query(BillingRecord).count() == 1
    assert sub.current_period_end == original_end
    confirm_institution_payment_claim(db, inst.id, "MOMO-456", "momo_personal", actor=admin)
    assert sub.current_period_end == original_end + timedelta(days=30)


def test_expired_subscription_does_not_reactivate_from_legacy_flags(state):
    db, inst, admin, staff = state
    seed_subscription_plans(db)
    confirm_institution_payment_claim(db, inst.id, "MOMO-expiry", "momo_personal", actor=admin)
    sub = db.query(InstitutionSubscription).filter_by(institution_id=inst.id).one()
    sub.current_period_end = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1)
    db.commit()
    first = get_institution_billing(db, inst.id)
    second = get_institution_billing(db, inst.id)
    assert first["subscription"]["status"] == second["subscription"]["status"] == "past_due"
    assert inst.billing_status == "expired"


# ── paid plans start when the admin confirms, then expire and stay capped on their own ──

def test_confirming_a_payment_starts_one_month_at_the_monthly_price_even_if_a_year_was_asked_for(state):
    """Billing is monthly only. An old "annual" choice is treated as monthly: 30 days at one tenth of the old yearly figure."""
    from app.services.billing_service import seed_subscription_plans as seed
    db, inst, admin, staff = state
    seed(db)
    inst.selected_tier, inst.payment_claim_interval = "growth", "annual"
    confirm_institution_payment_claim(db, inst.id, "MOMO-ANNUAL-1", "momo_personal", actor=admin)
    sub = db.query(InstitutionSubscription).filter_by(institution_id=inst.id).one()
    assert (sub.current_period_end - sub.current_period_start).days == 30
    assert sub.plan.slug == "growth" and sub.plan.document_limit_monthly == 350
    assert db.query(BillingRecord).filter_by(institution_id=inst.id).one().amount_cents == 30000


def test_a_paid_plan_expires_by_itself_even_while_the_charges_switch_is_off(state, monkeypatch):
    from app.services.billing_service import process_subscription_reminders_and_expiry
    db, inst, admin, staff = state
    seed_subscription_plans(db)
    monkeypatch.setattr(settings, "BILLING_CHARGES_ENABLED", False)
    confirm_institution_payment_claim(db, inst.id, "MOMO-EXPIRE-1", "momo_personal", actor=admin)
    sub = db.query(InstitutionSubscription).filter_by(institution_id=inst.id).one()
    sub.current_period_end = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=1)
    db.commit()
    process_subscription_reminders_and_expiry(db)
    db.refresh(sub)
    db.refresh(inst)
    assert sub.plan.slug == "free" and inst.billing_status == "expired"


def test_a_batch_over_the_monthly_plan_limit_is_refused_before_anything_is_issued(state, monkeypatch):
    from app.services import billing_service
    db, inst, admin, staff = state
    seed_subscription_plans(db)
    monkeypatch.setattr(settings, "BILLING_CHARGES_ENABLED", False)
    confirm_institution_payment_claim(db, inst.id, "MOMO-CAP-1", "momo_personal", actor=admin)  # Starter: 150 a month
    monkeypatch.setattr(billing_service, "_usage_counts", lambda db, institution_id, sub=None: {"documents_this_month": 140})
    billing_service.assert_batch_fits_plan(db, inst.id, 10)
    with pytest.raises(HTTPException) as caught:
        billing_service.assert_batch_fits_plan(db, inst.id, 11)
    assert caught.value.status_code == 402 and "Nothing has been issued" in caught.value.detail


# ── the super admin can edit a plan and it applies at once ──

def test_super_admin_plan_edit_changes_what_everyone_sees_immediately(state):
    from app.services.billing_service import admin_update_plan, list_admin_billing
    db, inst, admin, staff = state
    seed_subscription_plans(db)
    admin_update_plan(db, "starter", monthly_price_rwf=18000, document_limit_monthly=200, actor=admin)
    plans = {p["slug"]: p for p in list_admin_billing(db)["plans"]}
    assert plans["starter"]["price_monthly_rwf"] == 18000 and plans["starter"]["document_limit_monthly"] == 200
    assert plans["starter"]["features"][0]["label"].startswith("Up to 200 documents")
    assert db.query(AuditLog).filter_by(action="billing.plan_edited").count() == 1


def test_a_plan_edit_that_breaks_the_ladder_is_refused(state):
    from app.services.billing_service import admin_update_plan
    db, inst, admin, staff = state
    seed_subscription_plans(db)
    with pytest.raises(HTTPException) as caught:
        admin_update_plan(db, "starter", document_limit_monthly=100, actor=admin)  # fewer than Free's 150
    assert caught.value.status_code == 400 and "fewer documents" in caught.value.detail
    with pytest.raises(HTTPException) as caught:
        admin_update_plan(db, "growth", monthly_price_rwf=10000, actor=admin)  # cheaper than Starter
    assert "cannot cost less" in caught.value.detail
    with pytest.raises(HTTPException) as caught:
        admin_update_plan(db, "free", document_limit_monthly=999, actor=admin)
    assert caught.value.status_code == 404


def test_the_paid_month_counts_from_the_admin_activation_and_both_issuing_checks_agree(state, monkeypatch):
    """MoMo: the institution claims a payment, the super admin activates later. The 30 days start at the activation,
    issuing is allowed during them, and both issuing checks (trial record and subscription) block once they end."""
    from app.services.billing_service import assert_can_issue_document
    from app.services.trial_service import check_issuance_permitted

    db, inst, admin, staff = state
    seed_subscription_plans(db)
    monkeypatch.setattr(settings, "BILLING_CHARGES_ENABLED", False)  # no card account yet: MoMo only
    inst.last_payment_date = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=4)  # claimed 4 days ago
    db.commit()

    before = datetime.now(timezone.utc).replace(tzinfo=None)
    confirm_institution_payment_claim(db, inst.id, "MOMO-ACTIVATE-1", "momo_personal", actor=admin)
    sub = db.query(InstitutionSubscription).filter_by(institution_id=inst.id).one()
    assert sub.current_period_start >= before  # the activation, not the claim four days earlier
    assert (sub.current_period_end - sub.current_period_start).days == 30

    check_issuance_permitted(inst)
    assert_can_issue_document(db, inst.id)  # both allow issuing during the paid month

    sub.current_period_end = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1)
    db.commit()
    with pytest.raises(HTTPException) as subscription_block:
        assert_can_issue_document(db, inst.id)
    assert subscription_block.value.status_code == 402  # issuing runs this check first, so it is refused here
    db.rollback()  # as a refused request does

    from app.services.billing_service import process_subscription_reminders_and_expiry
    process_subscription_reminders_and_expiry(db)  # the daily billing job records the expiry
    db.refresh(inst)
    assert inst.billing_status == "expired"
    db.refresh(sub)
    assert sub.plan.slug == "free"  # back on the free plan, whose limits the trial record enforces
    with pytest.raises(HTTPException):
        check_issuance_permitted(inst)  # so issuing stays refused until the next activation
