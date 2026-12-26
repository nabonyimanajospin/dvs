"""Billing catalog structure and complimentary period behavior."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.database import Base
from app.core.config import settings
from app.models.billing import InstitutionSubscription, SubscriptionPlan
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.services.billing_service import (
    DEFAULT_PLANS,
    ensure_institution_subscription,
    evaluate_subscription_period,
    get_institution_billing,
    seed_subscription_plans,
)


def _session():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    return Session()


def test_seed_creates_four_rwf_plans():
    db = _session()
    seed_subscription_plans(db)
    plans = (
        db.query(SubscriptionPlan)
        .filter(SubscriptionPlan.is_active.is_(True), SubscriptionPlan.is_public.is_(True))
        .order_by(SubscriptionPlan.sort_order.asc())
        .all()
    )
    assert [p.slug for p in plans] == ["free", "starter", "growth", "institutional"]
    assert [p.price_annual_rwf for p in plans] == [0, 150000, 300000, 600000]
    assert all(p.currency == "RWF" for p in plans)
    assert all(isinstance(p.features, list) and len(p.features) >= 3 for p in plans)
    assert len(DEFAULT_PLANS) == 4
    db.close()


def test_institution_billing_is_free_with_no_period_expiry():
    db = _session()
    seed_subscription_plans(db)
    inst = Institution(
        id=uuid4(),
        name="Test University",
        code="TST",
        official_email="admin@test.ac.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()

    sub = ensure_institution_subscription(db, inst.id)
    db.commit()
    assert sub.is_comped is True
    assert sub.current_period_end is None

    payload = get_institution_billing(db, inst.id)
    assert payload["is_free_now"] is True
    assert payload["effective_price_monthly_cents"] == 0
    assert payload["subscription"]["expires"] is False
    assert len(payload["available_plans"]) == 4
    assert "free" in payload["display_message"].lower()
    assert "up to 150 documents" in payload["display_message"]

    inst.trial_doc_quota = 500  # an administrator may give one institution a larger trial
    db.commit()
    assert "up to 500 documents" in get_institution_billing(db, inst.id)["display_message"]
    db.close()


def test_evaluate_period_clears_expiry_while_complimentary():
    db = _session()
    seed_subscription_plans(db)
    inst = Institution(
        id=uuid4(),
        name="Test University 2",
        code="TS2",
        official_email="admin2@test.ac.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()
    sub = ensure_institution_subscription(db, inst.id)
    # SECURITY: Use timezone-aware datetime instead of deprecated utcnow()
    sub.current_period_end = datetime.now(timezone.utc) - timedelta(days=1)
    evaluate_subscription_period(db, sub)
    assert sub.current_period_end is None
    assert sub.is_comped is True
    assert settings.BILLING_CHARGES_ENABLED is False
    db.close()


def test_seed_does_not_overwrite_manually_set_price():
    """Q19 regression: seeding twice must not overwrite an operator-set price."""
    db = _session()
    seed_subscription_plans(db)

    # Operator adjusts growth plan price
    growth = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == "growth").first()
    assert growth is not None
    growth.price_annual_rwf = 888888
    db.commit()

    # Simulate restart — seed again
    seed_subscription_plans(db)

    growth = db.query(SubscriptionPlan).filter(SubscriptionPlan.slug == "growth").first()
    assert growth.price_annual_rwf == 888888, (
        "seed_subscription_plans must not overwrite an operator-modified price"
    )
    db.close()


def test_paid_plan_wording_matches_the_document_limit():
    from app.services.billing_service import DEFAULT_PLANS, documents_feature

    assert documents_feature(100) == "Up to 100 documents / month (1,200 / year)"
    paid = [plan for plan in DEFAULT_PLANS if plan["slug"] in {"starter", "growth", "institutional"}]
    assert len(paid) == 3
    for plan in paid:
        first_line = plan["features"][0]["label"]
        assert first_line == documents_feature(plan["document_limit_monthly"]), plan["slug"]


def test_the_card_text_always_follows_the_real_monthly_limit_even_if_stored_text_is_stale():
    from types import SimpleNamespace

    from app.services.billing_service import features_with_live_allowance

    stale = SimpleNamespace(slug="starter", document_limit_monthly=150, features=[
        {"key": "f0", "label": "100 docs/mo · 1,200 docs/yr", "included": True},
        {"key": "f1", "label": "Up to 10 team users", "included": True},
    ])
    labels = [f["label"] for f in features_with_live_allowance(stale)]
    assert labels[0] == "Up to 150 documents / month (1,800 / year)"
    assert labels.count("Up to 10 team users") == 1 and not any("100 docs" in label for label in labels)
