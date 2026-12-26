"""Card payment from start to unlock. Stripe's own library checks the signatures; only the calls that would go over the
internet are replaced. No real key is used, and card payment stays switched off in the product."""
import hashlib
import hmac
import json
import time
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import get_db
from app.main import app
from app.models.billing import BillingRecord, InstitutionSubscription
from app.models.enums import BillingRecordStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services import payment_service as payments
from app.services.billing_service import get_plan_by_slug, seed_subscription_plans

SECRET = "whsec_only_for_this_test"  # gitleaks:allow


@pytest.fixture
def shop(db, monkeypatch):
    import stripe

    monkeypatch.setattr(settings, "BILLING_CHARGES_ENABLED", True)
    monkeypatch.setattr(settings, "STRIPE_SECRET_KEY", "sk_test_not_real")
    monkeypatch.setattr(settings, "STRIPE_WEBHOOK_SECRET", SECRET)
    seed_subscription_plans(db)
    inst = Institution(name="Card College", code="CARD", official_email="office@card.test", status=InstitutionStatus.approved)
    db.add(inst)
    db.flush()
    actor = User(email="admin@card.test", role=UserRole.institution_admin, password_hash="x", institution_id=inst.id, is_active=True)
    db.add(actor)
    db.flush()

    asked = {}

    def create(**request):
        asked.update(request)
        return SimpleNamespace(id="cs_test_1", url="https://checkout.stripe.test/cs_test_1")

    monkeypatch.setattr(stripe.checkout.Session, "create", create)
    plan = get_plan_by_slug(db, "starter")
    start = payments.create_card_checkout(db, institution_id=inst.id, plan=plan, institution=inst, actor=actor)
    record = db.query(BillingRecord).filter_by(institution_id=inst.id).one()
    paid = SimpleNamespace(id="cs_test_1", payment_status="paid", amount_total=record.amount_cents, currency=record.currency.lower(),
                           client_reference_id=str(inst.id), customer="cus_1")
    monkeypatch.setattr(stripe.checkout.Session, "retrieve", lambda _id: paid)
    return SimpleNamespace(inst=inst, plan=plan, actor=actor, record=record, paid=paid, asked=asked, start=start, stripe=stripe, monkeypatch=monkeypatch)


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    yield TestClient(app, raise_server_exceptions=False)
    app.dependency_overrides.pop(get_db, None)


def _event(kind="checkout.session.completed", secret=SECRET, session="cs_test_1"):
    body = json.dumps({"id": "evt_1", "object": "event", "type": kind, "data": {"object": {"id": session, "object": "checkout.session"}}})
    now = int(time.time())
    mark = hmac.new(secret.encode(), f"{now}.{body}".encode(), hashlib.sha256).hexdigest()
    return {"content": body, "headers": {"stripe-signature": f"t={now},v1={mark}", "content-type": "application/json"}}


def _post(client, **event):
    return client.post("/api/v1/webhooks/stripe", **_event(**event))


def test_starting_a_payment_asks_for_the_plan_price_and_unlocks_nothing(db, shop):
    price = shop.asked["line_items"][0]["price_data"]
    assert price["unit_amount"] == shop.record.amount_cents > 0
    assert shop.asked["client_reference_id"] == str(shop.inst.id)
    assert shop.start["checkout_url"].startswith("https://")
    assert (shop.record.status, shop.record.provider_reference) == (BillingRecordStatus.pending, "cs_test_1")
    subscription = db.query(InstitutionSubscription).filter_by(institution_id=shop.inst.id).first()
    assert subscription is None or subscription.plan_id != shop.plan.id


def test_a_signed_message_from_stripe_unlocks_the_plan_once(db, shop, client):
    answer = _post(client)
    assert answer.status_code == 200 and answer.json()["data"]["handled"] is True
    subscription = db.query(InstitutionSubscription).filter_by(institution_id=shop.inst.id).one()
    assert subscription.plan_id == shop.plan.id and shop.record.status == BillingRecordStatus.paid
    until = subscription.current_period_end

    assert _post(client).status_code == 200  # Stripe may send the same message again
    db.refresh(subscription)
    assert subscription.current_period_end == until


@pytest.mark.parametrize("event", [{"secret": "whsec_wrong"}])
def test_a_message_with_a_wrong_signature_changes_nothing(db, shop, client, event):
    assert _post(client, **event).status_code == 400
    assert client.post("/api/v1/webhooks/stripe", content="{}").status_code == 400
    assert shop.record.status == BillingRecordStatus.pending


@pytest.mark.parametrize("field, value", [("amount_total", 1), ("currency", "usd"), ("client_reference_id", "someone-else")])
def test_a_payment_that_does_not_match_the_order_unlocks_nothing(db, shop, client, field, value):
    setattr(shop.paid, field, value)
    assert _post(client).status_code == 409
    assert shop.record.status == BillingRecordStatus.pending


def test_an_unpaid_session_unlocks_nothing(shop, client):
    shop.paid.payment_status = "unpaid"
    assert _post(client).json()["data"]["handled"] is False
    assert shop.record.status == BillingRecordStatus.pending


def test_if_stripe_cannot_be_reached_the_message_is_refused_so_it_is_sent_again(db, shop, client):
    def broken(_id):
        raise ConnectionError("no network")

    shop.monkeypatch.setattr(shop.stripe.checkout.Session, "retrieve", broken)
    assert _post(client).status_code == 500
    # The same problem on the browser's return page is not an error for the person.
    assert payments.fulfill_checkout_by_session_id(db, "cs_test_1") is False


def test_an_expired_checkout_is_closed_but_never_undoes_a_payment(db, shop, client):
    assert _post(client, kind="checkout.session.expired").json()["data"]["handled"] is True
    assert shop.record.status == BillingRecordStatus.failed
    shop.record.status = BillingRecordStatus.paid
    db.flush()
    _post(client, kind="checkout.session.expired")
    assert shop.record.status == BillingRecordStatus.paid


def test_unknown_sessions_and_other_messages_are_acknowledged_without_effect(shop, client):
    assert _post(client, session="cs_unknown").json()["data"]["handled"] is False
    assert _post(client, kind="customer.created").json()["data"]["handled"] is False


def test_another_institution_cannot_use_the_session(db, shop):
    from uuid import uuid4

    with pytest.raises(HTTPException) as refused:
        payments.fulfill_checkout_by_session_id(db, "cs_test_1", institution_id=uuid4())
    assert refused.value.status_code == 404


def test_cancelling_closes_only_a_waiting_payment(db, shop):
    payments.mark_checkout_cancelled(db, "cs_test_1")
    assert shop.record.status == BillingRecordStatus.failed
    shop.record.status = BillingRecordStatus.paid
    db.flush()
    payments.mark_checkout_cancelled(db, "cs_test_1")
    assert shop.record.status == BillingRecordStatus.paid


def test_if_stripe_refuses_to_start_no_payment_is_left_behind(db, shop):
    def refuse(**_request):
        raise RuntimeError("card service down")

    shop.monkeypatch.setattr(shop.stripe.checkout.Session, "create", refuse)
    with pytest.raises(HTTPException) as refused:
        payments.create_card_checkout(db, institution_id=shop.inst.id, plan=shop.plan, institution=shop.inst, actor=shop.actor)
    assert refused.value.status_code == 502
    assert "card service down" not in refused.value.detail


def test_the_address_is_closed_while_card_payment_is_off(shop, client):
    shop.monkeypatch.setattr(settings, "STRIPE_SECRET_KEY", "")
    assert _post(client).status_code == 503
    shop.monkeypatch.setattr(settings, "STRIPE_SECRET_KEY", "sk_test_not_real")
    shop.monkeypatch.setattr(settings, "STRIPE_WEBHOOK_SECRET", "")
    assert _post(client).status_code == 503
