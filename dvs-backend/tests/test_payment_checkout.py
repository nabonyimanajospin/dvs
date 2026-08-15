"""Payment / Stripe checkout readiness."""

from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.database import Base
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.billing_service import (
    create_institution_plan_checkout,
    get_institution_billing,
    record_manual_institution_payment,
    seed_subscription_plans,
)
from app.services.payment_service import card_payments_configured, payment_public_config


def _session():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    return Session()


def test_card_payments_not_ready_by_default(monkeypatch):
    monkeypatch.setattr("app.services.payment_service.settings.BILLING_CHARGES_ENABLED", False)
    monkeypatch.setattr("app.services.payment_service.settings.STRIPE_SECRET_KEY", "")
    assert card_payments_configured() is False
    cfg = payment_public_config()
    assert cfg["card_payments_ready"] is False
    assert cfg["payment_provider"] is None


def test_checkout_waived_when_stripe_not_configured(monkeypatch):
    monkeypatch.setattr("app.services.payment_service.settings.BILLING_CHARGES_ENABLED", False)
    monkeypatch.setattr("app.services.payment_service.settings.STRIPE_SECRET_KEY", "")

    db = _session()
    inst = Institution(
        id=uuid4(),
        name="Pay Test U",
        code="PAY",
        official_email="pay@test.ac.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    actor = User(
        id=uuid4(),
        institution_id=inst.id,
        email="pay@test.ac.rw",
        password_hash="x",
        role=UserRole.institution_admin,
        is_active=True,
    )
    db.add(actor)
    db.commit()
    seed_subscription_plans(db)

    result = create_institution_plan_checkout(db, inst.id, "starter", actor=actor)
    assert result["mode"] == "waived"
    assert result["billing"]["plan"]["slug"] == "starter"
    db.close()


def test_billing_payload_includes_payment_flags(monkeypatch):
    monkeypatch.setattr("app.services.payment_service.settings.BILLING_CHARGES_ENABLED", True)
    monkeypatch.setattr("app.services.payment_service.settings.STRIPE_SECRET_KEY", "sk_test_abc")
    monkeypatch.setattr("app.services.payment_service.settings.STRIPE_PUBLISHABLE_KEY", "pk_test_abc")

    db = _session()
    inst = Institution(
        id=uuid4(),
        name="Flags U",
        code="FLG",
        official_email="flags@test.ac.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()
    seed_subscription_plans(db)

    payload = get_institution_billing(db, inst.id)
    assert payload["card_payments_ready"] is True
    assert payload["payment_provider"] == "stripe"
    assert payload["publishable_key"] == "pk_test_abc"
    assert "cash" in payload["accepted_methods"]
    db.close()


def test_manual_payment_records_and_activates_plan(monkeypatch):
    monkeypatch.setattr("app.services.payment_service.settings.BILLING_CHARGES_ENABLED", True)
    monkeypatch.setattr("app.services.payment_service.settings.STRIPE_SECRET_KEY", "")

    db = _session()
    inst = Institution(
        id=uuid4(),
        name="Manual Pay U",
        code="MAN",
        official_email="manual@test.ac.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    admin = User(
        id=uuid4(),
        email="admin@dvs.rw",
        password_hash="x",
        role=UserRole.super_admin,
        is_active=True,
    )
    db.add(admin)
    db.commit()
    seed_subscription_plans(db)

    billing = record_manual_institution_payment(
        db,
        inst.id,
        "professional",
        "cash",
        "RCPT-12345",
        actor=admin,
        notes="Paid at office",
    )
    assert billing["plan"]["slug"] == "professional"
    assert billing["subscription"]["is_comped"] is False
    assert billing["billing_history"][0]["status"] == "paid"
    assert billing["billing_history"][0]["payment_provider"] == "cash"
    db.close()


def test_checkout_manual_when_charges_on_without_stripe(monkeypatch):
    monkeypatch.setattr("app.services.payment_service.settings.BILLING_CHARGES_ENABLED", True)
    monkeypatch.setattr("app.services.payment_service.settings.STRIPE_SECRET_KEY", "")

    db = _session()
    inst = Institution(
        id=uuid4(),
        name="Manual Checkout U",
        code="MCH",
        official_email="mch@test.ac.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    actor = User(
        id=uuid4(),
        institution_id=inst.id,
        email="mch@test.ac.rw",
        password_hash="x",
        role=UserRole.institution_admin,
        is_active=True,
    )
    db.add(actor)
    db.commit()
    seed_subscription_plans(db)

    result = create_institution_plan_checkout(db, inst.id, "starter", actor=actor)
    assert result["mode"] == "manual"
    assert result["manual_payments_ready"] is True
    db.close()
