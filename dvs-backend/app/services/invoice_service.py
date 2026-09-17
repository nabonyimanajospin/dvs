"""
DDVS Invoice Service (Phase One)
Generates clean HTML/PDF invoices using company details read from env vars.

Invoice generation is GATED on billing_details_configured() — all four
company detail env vars (BILLING_COMPANY_NAME, BILLING_COMPANY_TIN,
BILLING_MOMO_NUMBER, BILLING_BANK_ACCOUNT) must be set to non-placeholder
values before this service will produce output.  While any value is still
[PENDING], the endpoint raises HTTP 503 so placeholder text is never
delivered to institutions.
"""

from datetime import datetime, timezone
from html import escape

from fastapi import HTTPException

from app.core.billing_config import (
    INITIAL_PRICING_TIERS,
    billing_details_configured,
    get_bank_account,
    get_company_name,
    get_company_tin,
    get_momo_number,
)
from app.models.institution import Institution


def _assert_billing_details_ready() -> None:
    """Raise 503 if company billing details are still placeholder values."""
    if not billing_details_configured():
        raise HTTPException(
            status_code=503,
            detail={
                "code": "BILLING_DETAILS_NOT_CONFIGURED",
                "message": (
                    "Invoice generation is not yet available. "
                    "The platform operator must configure company billing details "
                    "(BILLING_COMPANY_NAME, BILLING_COMPANY_TIN, BILLING_MOMO_NUMBER, "
                    "BILLING_BANK_ACCOUNT) before invoices can be issued."
                ),
            },
        )


def generate_institution_invoice_data(institution: Institution) -> dict:
    """Generate structured invoice data for an institution.

    Raises HTTP 503 if company billing details are not configured.
    """
    _assert_billing_details_ready()

    now = datetime.now(timezone.utc)
    tier_slug = (institution.selected_tier or "starter").lower()

    tier_info = next(
        (t for t in INITIAL_PRICING_TIERS if t["tier_key"] == tier_slug),
        INITIAL_PRICING_TIERS[0],
    )

    amount_due_rwf = tier_info["price_rwf_annual"]
    quota_docs = tier_info["doc_quota_annual"]

    # Fetch company details at render time (env-var driven, no module-level cache)
    company_name = get_company_name()
    company_tin = get_company_tin()
    momo_number = get_momo_number()
    bank_account = get_bank_account()

    return {
        "invoice_number": f"INV-{now.strftime('%Y%m%d')}-{str(institution.id)[:6].upper()}",
        "date_issued": now.strftime("%Y-%m-%d"),
        "due_date": (now.replace(hour=23, minute=59)).strftime("%Y-%m-%d"),
        "institution_name": institution.name,
        "institution_code": institution.code,
        "official_email": institution.official_email,
        "selected_tier": tier_info["name"],
        "included_quota_docs": quota_docs,
        "amount_due_rwf": amount_due_rwf,
        "amount_due_formatted": f"{amount_due_rwf:,} RWF",
        "billing_period": f"1 Year ({now.strftime('%Y')} - {now.year + 1})",
        "invoice_ready": True,
        "company_billing_info": {
            "company_name": company_name,
            "tin": company_tin,
            "momo_pay_code": momo_number,
            "bank_account": bank_account,
        },
        "payment_instructions": (
            f"1. Send {amount_due_rwf:,} RWF to MoMo Pay: {momo_number}\n"
            f"2. Include Institution Code '{institution.code}' in reference.\n"
            f"3. An administrator will confirm your payment reference ID and activate your plan."
        ),
    }


def generate_invoice_html(institution: Institution) -> str:
    """Generate HTML rendering of the invoice.

    Raises HTTP 503 if company billing details are not configured.
    """
    inv = generate_institution_invoice_data(institution)
    comp = {key: escape(str(value), quote=True) for key, value in inv["company_billing_info"].items()}
    inv = {key: escape(value, quote=True) if isinstance(value, str) else value for key, value in inv.items()}

    return f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>Invoice {inv['invoice_number']}</title>
    <style>
        body {{ font-family: 'Segoe UI', Arial, sans-serif; background: #f8fafc; color: #0f172a; padding: 40px; }}
        .invoice-box {{ max-width: 800px; margin: auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 40px; shadow: 0 4px 6px -1px rgba(0,0,0,0.1); }}
        .header {{ display: flex; justify-content: space-between; border-b: 2px solid #0a5fa3; padding-bottom: 20px; margin-bottom: 30px; }}
        .company-title {{ font-size: 24px; font-weight: bold; color: #0a5fa3; }}
        .badge-placeholder {{ background: #fef3c7; color: #92400e; border: 1px solid #fde68a; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: bold; }}
        .table {{ width: 100%; border-collapse: collapse; margin: 20px 0; }}
        .table th, .table td {{ padding: 12px; text-align: left; border-bottom: 1px solid #e2e8f0; }}
        .table th {{ background: #f1f5f9; color: #475569; }}
        .total-box {{ background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 20px; text-align: right; margin-top: 20px; }}
        .instructions {{ background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 20px; margin-top: 30px; font-size: 13px; line-height: 1.6; }}
    </style>
</head>
<body>
    <div class="invoice-box">
        <div class="header">
            <div>
                <div class="company-title">Digital Document Verification System (DDVS)</div>
                <div style="margin-top: 6px;"><span class="badge-placeholder">TIN: {comp['tin']}</span></div>
            </div>
            <div style="text-align: right;">
                <h2 style="margin: 0; color: #334155;">OFFICIAL INVOICE</h2>
                <div style="font-family: monospace; font-weight: bold; color: #0a5fa3;">{inv['invoice_number']}</div>
                <div style="font-size: 13px; color: #64748b; margin-top: 4px;">Issued: {inv['date_issued']}</div>
            </div>
        </div>

        <table style="width: 100%; margin-bottom: 30px;">
            <tr>
                <td style="width: 50%;">
                    <strong style="color: #64748b; font-size: 12px; text-transform: uppercase;">Billed To:</strong><br>
                    <strong style="font-size: 16px; color: #0f172a;">{inv['institution_name']}</strong><br>
                    Code: <code>{inv['institution_code']}</code><br>
                    Email: {inv['official_email']}
                </td>
                <td style="width: 50%; text-align: right;">
                    <strong style="color: #64748b; font-size: 12px; text-transform: uppercase;">Payable To:</strong><br>
                    <strong style="font-size: 15px;">{comp['company_name']}</strong><br>
                    MoMo Pay: <code>{comp['momo_pay_code']}</code><br>
                    Bank Account: <code>{comp['bank_account']}</code>
                </td>
            </tr>
        </table>

        <table class="table">
            <thead>
                <tr>
                    <th>Description</th>
                    <th>Quota Included</th>
                    <th>Period</th>
                    <th style="text-align: right;">Amount (RWF)</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>DDVS Annual Subscription — {inv['selected_tier']} Tier</strong></td>
                    <td>{inv['included_quota_docs']:,} documents/year</td>
                    <td>{inv['billing_period']}</td>
                    <td style="text-align: right; font-weight: bold;">{inv['amount_due_formatted']}</td>
                </tr>
            </tbody>
        </table>

        <div class="total-box">
            <span style="font-size: 14px; color: #475569;">Total Amount Due: </span>
            <strong style="font-size: 22px; color: #0a5fa3; margin-left: 10px;">{inv['amount_due_formatted']}</strong>
        </div>

        <div class="instructions">
            <h4 style="margin: 0 0 10px 0; color: #92400e;">📌 Payment Instructions (Phase One)</h4>
            <div>1. Transfer <strong>{inv['amount_due_formatted']}</strong> via personal MoMo Pay code: <code>{comp['momo_pay_code']}</code></div>
            <div>2. Enter Institution Code <strong>{inv['institution_code']}</strong> in the transaction reference note.</div>
            <div>3. An administrator will verify the transaction ID in the internal payments panel and update your account to <strong>Active Paid</strong> status.</div>
        </div>
    </div>
</body>
</html>"""
