"""The platform administrator is told exactly which payment settings are missing."""
from app.core.config import settings
from app.services.payment_service import payment_setup_status


def _set(monkeypatch, **values):
    for key, value in values.items():
        monkeypatch.setattr(settings, key, value)


def test_a_fresh_install_lists_everything_that_is_missing(monkeypatch):
    _set(monkeypatch, BILLING_CHARGES_ENABLED=False, BILLING_COMPANY_NAME="[COMPANY_NAME_PENDING]",
         BILLING_MOMO_NUMBER="[MOMO_NUMBER_PENDING — DO NOT SEND YET]", BILLING_BANK_ACCOUNT="[BANK_ACCOUNT_PENDING]",
         BILLING_COMPANY_TIN="[COMPANY_TIN_PENDING]")
    status = payment_setup_status()
    assert status["manual_payments_ready"] is False and status["invoices_ready"] is False
    assert [item["setting"] for item in status["missing"]] == [
        "BILLING_CHARGES_ENABLED", "BILLING_COMPANY_NAME", "BILLING_MOMO_NUMBER or BILLING_BANK_ACCOUNT", "BILLING_COMPANY_TIN",
    ]


def test_with_name_and_a_number_and_charges_on_institutions_can_be_told_how_to_pay(monkeypatch):
    _set(monkeypatch, BILLING_CHARGES_ENABLED=True, BILLING_COMPANY_NAME="DDVS Ltd", BILLING_MOMO_NUMBER="0780000000",
         BILLING_BANK_ACCOUNT="[BANK_ACCOUNT_PENDING]", BILLING_COMPANY_TIN="[COMPANY_TIN_PENDING]")
    status = payment_setup_status()
    assert status["manual_payments_ready"] is True
    assert [item["setting"] for item in status["missing"]] == ["BILLING_COMPANY_TIN"]
    assert status["invoices_ready"] is False


def test_nothing_is_missing_when_everything_is_set(monkeypatch):
    _set(monkeypatch, BILLING_CHARGES_ENABLED=True, BILLING_COMPANY_NAME="DDVS Ltd", BILLING_MOMO_NUMBER="",
         BILLING_BANK_ACCOUNT="BK 000-111", BILLING_COMPANY_TIN="123456789")
    status = payment_setup_status()
    assert status["missing"] == [] and status["manual_payments_ready"] and status["invoices_ready"]


def test_card_payment_lists_exactly_the_settings_it_still_needs_and_never_their_values(monkeypatch):
    _set(monkeypatch, BILLING_CHARGES_ENABLED=True, STRIPE_SECRET_KEY="", STRIPE_PUBLISHABLE_KEY="pk_test_visible",
         STRIPE_WEBHOOK_SECRET="")
    status = payment_setup_status()
    assert status["card_payments_ready"] is False
    assert [item["setting"] for item in status["card_missing"]] == ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]
    assert "pk_test_visible" not in str(status)
    assert "/api/v1/webhooks/stripe" in status["card_missing"][1]["what"]


def test_card_payment_is_ready_only_with_both_keys_and_the_webhook_secret(monkeypatch):
    _set(monkeypatch, BILLING_CHARGES_ENABLED=True, STRIPE_SECRET_KEY="sk_test_x", STRIPE_PUBLISHABLE_KEY="pk_test_x",
         STRIPE_WEBHOOK_SECRET="")
    assert payment_setup_status()["card_payments_ready"] is False  # without the webhook a paid card would never activate
    monkeypatch.setattr(settings, "STRIPE_WEBHOOK_SECRET", "whsec_x")
    status = payment_setup_status()
    assert status["card_payments_ready"] is True and status["card_missing"] == []
