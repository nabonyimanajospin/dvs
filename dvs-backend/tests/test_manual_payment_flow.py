"""The whole MoMo payment as people do it, over the API, with invented payment details: the institution reports a payment,
the administrator refuses or confirms it, the plan opens for 30 days, and the invoice shows the same price."""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.main import app
from app.models.billing import BillingRecord, InstitutionSubscription
from app.models.enums import BillingRecordStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.billing_service import get_plan_by_slug, seed_subscription_plans

PAYMENTS = "/api/v1/admin/payments"


@pytest.fixture
def desk(db, monkeypatch):
    for name, value in (("BILLING_CHARGES_ENABLED", True), ("BILLING_COMPANY_NAME", "Test Company"), ("BILLING_COMPANY_TIN", "000000000"),
                        ("BILLING_MOMO_NUMBER", "*000*1#"), ("BILLING_BANK_ACCOUNT", "TEST-ACCOUNT"), ("STRIPE_SECRET_KEY", "")):
        monkeypatch.setattr(settings, name, value)
    seed_subscription_plans(db)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    inst = Institution(name="Momo College", code="MOMO", official_email="office@momo.test", status=InstitutionStatus.approved, terms_agreed_at=now,
                       billing_status="trial_expired", trial_end_date=now - timedelta(days=1), paid_status="unpaid")
    db.add(inst)
    db.flush()
    people = {
        "office": User(email="admin@momo.test", role=UserRole.institution_admin, password_hash="x", institution_id=inst.id, is_active=True, password_changed_at=now),
        "registrar": User(email="reg@momo.test", role=UserRole.registrar, password_hash="x", institution_id=inst.id, is_active=True, password_changed_at=now),
        "boss": User(email="boss@ddvs.test", role=UserRole.super_admin, password_hash="x", is_active=True, password_changed_at=now),
    }
    db.add_all(people.values())
    db.flush()
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app)

    class Desk:
        institution = inst
        plan = get_plan_by_slug(db, "starter")

        def call(self, who, method, path, **body):
            app.dependency_overrides[get_current_user] = lambda: people[who]
            return client.request(method, path, **({"json": body} if body else {}))

        def claim(self, reference="TX-1", who="office"):
            return self.call(who, "POST", "/api/v1/institutions/claim-payment", selected_tier="starter", momo_reference=reference)

        def confirm(self, reference="TX-1", who="boss"):
            return self.call(who, "POST", f"{PAYMENTS}/confirm", institution_id=str(inst.id), momo_transaction_reference=reference)

        def reject(self, who="boss"):
            return self.call(who, "POST", f"{PAYMENTS}/reject", institution_id=str(inst.id), rejection_reason="No such payment was received")

        def invoice(self, who="office"):
            return self.call(who, "GET", f"{PAYMENTS}/institutions/{inst.id}/invoice")

    yield Desk()
    app.dependency_overrides.pop(get_db, None)
    app.dependency_overrides.pop(get_current_user, None)


def _paid(db, desk):
    return db.query(BillingRecord).filter_by(institution_id=desk.institution.id, status=BillingRecordStatus.paid).all()


def test_report_refuse_report_again_confirm_and_unlock(db, desk):
    assert desk.claim("WRONG-1").status_code == 200
    assert desk.institution.paid_status == "payment_claimed" and desk.institution.billing_status == "trial_expired"  # reporting unlocks nothing
    assert desk.claim("OTHER-1").status_code == 409  # one report at a time

    assert desk.reject().status_code == 200
    assert (desk.institution.paid_status, desk.institution.payment_rejection_reason) == ("unpaid", "No such payment was received")
    assert _paid(db, desk) == [] and desk.reject().status_code == 409

    assert desk.claim("RIGHT-1").status_code == 200
    assert desk.institution.payment_rejection_reason is None
    answer = desk.confirm("RIGHT-1")
    assert answer.status_code == 200 and answer.json()["data"]["paid_status"] == "paid"
    [record] = _paid(db, desk)
    assert (record.amount_cents, record.currency, record.provider_reference) == (15000, "RWF", "RIGHT-1")
    subscription = db.query(InstitutionSubscription).filter_by(institution_id=desk.institution.id).one()
    assert subscription.plan_id == desk.plan.id
    assert subscription.current_period_end - subscription.current_period_start == timedelta(days=30)
    assert desk.institution.billing_status == "active_paid"


def test_confirming_the_same_payment_twice_gives_one_month(db, desk):
    desk.claim()
    assert desk.confirm().status_code == desk.confirm().status_code == 200
    assert len(_paid(db, desk)) == 1
    again = desk.call("boss", "POST", f"/api/v1/admin/billing/institutions/{desk.institution.id}/record-payment",
                      plan_slug="starter", payment_method="mobile_money", provider_reference="TX-1")
    assert again.status_code == 409 and len(_paid(db, desk)) == 1


def test_only_the_right_people_can_report_and_decide(db, desk):
    assert desk.claim(who="registrar").status_code == 403
    desk.claim()
    for who in ("office", "registrar"):
        assert desk.confirm(who=who).status_code == 403
        assert desk.reject(who=who).status_code == 403
    assert _paid(db, desk) == []


def test_the_invoice_shows_the_monthly_price_that_the_payment_is_recorded_with(db, desk):
    desk.institution.selected_tier = "starter"
    desk.plan.price_annual_rwf = 170000  # the administrator changed the price: 17,000 a month
    db.flush()
    before = desk.invoice()
    assert before.status_code == 200
    assert "17,000 RWF" in before.text and "170,000" not in before.text and "150,000" not in before.text
    assert "150 documents" in before.text and "30 days" in before.text and "Annual" not in before.text
    assert "How to pay" in before.text

    desk.claim()
    desk.confirm()
    assert _paid(db, desk)[0].amount_cents == 17000
    after = desk.invoice().text
    assert "Total paid" in after and "TX-1" in after and "How to pay" not in after


def test_no_invoice_is_made_from_placeholder_details(desk, monkeypatch):
    monkeypatch.setattr(settings, "BILLING_COMPANY_TIN", "[PENDING TIN]")
    assert desk.invoice().status_code == 503
