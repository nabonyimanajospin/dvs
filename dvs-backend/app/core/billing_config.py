"""
DDVS Phase One Billing & Payment Configuration
Centralized single-source-of-truth for company placeholders, tier catalogs, and feature flags.
"""

# Visible placeholders for unfinalized business credentials (DO NOT FABRICATE REAL VALUES)
COMPANY_NAME_PLACEHOLDER = "[COMPANY_NAME_PENDING]"
COMPANY_TIN_PLACEHOLDER = "[COMPANY_TIN_PENDING]"
MOMO_NUMBER_PLACEHOLDER = "[MOMO_NUMBER_PENDING — DO NOT SEND YET]"
BANK_ACCOUNT_PLACEHOLDER = "[BANK_ACCOUNT_PENDING]"

# Default Launch Pricing Tiers (Stored in RWF / year)
# Note: Marked as initial launch prices; prices can be updated in DB without redeploy.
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
