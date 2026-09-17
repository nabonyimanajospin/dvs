"""
DDVS Phase One Billing & Payment Configuration
Centralized single-source-of-truth for company details, tier catalogs, and feature flags.

Company billing details (BILLING_COMPANY_NAME, BILLING_COMPANY_TIN, etc.) are read from
environment variables via `settings` at call time. Set them before enabling invoice generation.
"""

from __future__ import annotations

from app.core.config import settings

# ---------------------------------------------------------------------------
# Marker string: any value that contains this substring is considered unset/placeholder.
# All four default placeholder values contain "PENDING" — real company details will not.
# ---------------------------------------------------------------------------
_PENDING_MARKER = "PENDING"


def get_company_name() -> str:
    """Return the configured company name (from BILLING_COMPANY_NAME env var)."""
    return settings.BILLING_COMPANY_NAME


def get_company_tin() -> str:
    """Return the configured company TIN (from BILLING_COMPANY_TIN env var)."""
    return settings.BILLING_COMPANY_TIN


def get_momo_number() -> str:
    """Return the configured MoMo number (from BILLING_MOMO_NUMBER env var)."""
    return settings.BILLING_MOMO_NUMBER


def get_bank_account() -> str:
    """Return the configured bank account (from BILLING_BANK_ACCOUNT env var)."""
    return settings.BILLING_BANK_ACCOUNT


def billing_details_configured() -> bool:
    """
    Return True only when ALL four company billing details have been set
    to real values (i.e. none of them still start with the [PENDING marker).

    Invoice generation is gated on this check.  As long as this returns
    False the invoice endpoint returns HTTP 503 so placeholder text is never
    delivered to institutions.

    Reads settings at call time so patching settings in tests works correctly.
    """
    values = [
        settings.BILLING_COMPANY_NAME,
        settings.BILLING_COMPANY_TIN,
        settings.BILLING_MOMO_NUMBER,
        settings.BILLING_BANK_ACCOUNT,
    ]
    return all(_PENDING_MARKER not in v for v in values)


# ---------------------------------------------------------------------------
# Backward-compat aliases used by existing callers that import these names.
# These are MODULE-LEVEL FUNCTIONS (not @property) so they can be called
# and patched in tests correctly.
# ---------------------------------------------------------------------------

def COMPANY_NAME_PLACEHOLDER() -> str:  # noqa: N802
    """Legacy alias for get_company_name(). Use get_company_name() in new code."""
    return get_company_name()


def COMPANY_TIN_PLACEHOLDER() -> str:  # noqa: N802
    """Legacy alias for get_company_tin(). Use get_company_tin() in new code."""
    return get_company_tin()


def MOMO_NUMBER_PLACEHOLDER() -> str:  # noqa: N802
    """Legacy alias for get_momo_number(). Use get_momo_number() in new code."""
    return get_momo_number()


def BANK_ACCOUNT_PLACEHOLDER() -> str:  # noqa: N802
    """Legacy alias for get_bank_account(). Use get_bank_account() in new code."""
    return get_bank_account()


# ---------------------------------------------------------------------------
# Default Launch Pricing Tiers (Stored in RWF / year)
# Note: Marked as initial launch prices; prices can be updated in DB without redeploy.
# seed_subscription_plans / seed_default_pricing_tiers use INSERT-ONLY logic —
# they will NOT overwrite prices that have already been set.
# ---------------------------------------------------------------------------

INITIAL_PRICING_TIERS = [
    {
        "tier_key": "starter",
        "name": "Starter",
        "price_rwf_monthly": 15000,
        "price_rwf_annual": 150000,
        "doc_quota_monthly": 100,
        "doc_quota_annual": 1200,
        "overage_per_doc_rwf": 80,
        "description": "Ideal for small institutes or specialized departments.",
    },
    {
        "tier_key": "growth",
        "name": "Growth",
        "price_rwf_monthly": 50000,
        "price_rwf_annual": 500000,
        "doc_quota_monthly": 500,
        "doc_quota_annual": 6000,
        "overage_per_doc_rwf": 65,
        "description": "Designed for mid-sized colleges and technical institutes.",
    },
    {
        "tier_key": "institutional",
        "name": "Institutional",
        "price_rwf_monthly": 225000,
        "price_rwf_annual": 2250000,
        "doc_quota_monthly": 3000,
        "doc_quota_annual": 36000,
        "overage_per_doc_rwf": 55,
        "description": "Full national-scale university or TVET capacity.",
    },
]

# Default trial parameters per institution
DEFAULT_TRIAL_DAYS = 90
DEFAULT_TRIAL_DOC_QUOTA = 150
DEFAULT_GRACE_PERIOD_DAYS = 7
