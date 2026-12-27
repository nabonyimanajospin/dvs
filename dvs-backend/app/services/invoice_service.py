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
from app.models.billing import SubscriptionPlan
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


def generate_institution_invoice_data(institution: Institution, plan: SubscriptionPlan | None = None) -> dict:
    """Generate structured invoice data for an institution: one month of its plan.

    ``plan`` is the plan as stored, so the invoice shows the price the administrator set and the amount a
    confirmed payment is recorded with. The launch prices are used only when no plan is given.

    Raises HTTP 503 if company billing details are not configured.
    """
    _assert_billing_details_ready()

    now = datetime.now(timezone.utc)
    tier_slug = (institution.selected_tier or "starter").lower()

    tier_info = next(
        (t for t in INITIAL_PRICING_TIERS if t["tier_key"] == tier_slug),
        INITIAL_PRICING_TIERS[0],
    )

    plan_name = tier_info["name"]
    amount_due_rwf = tier_info["price_rwf_monthly"]
    quota_docs = tier_info["doc_quota_monthly"]
    period_days = 30
    if plan is not None:
        from app.services.billing_service import plan_payment_terms

        plan_name = plan.name
        amount_due_rwf, period_days = plan_payment_terms(plan)
        quota_docs = plan.document_limit_monthly  # None means no limit

    paid = getattr(institution, "paid_status", None) == "paid" and getattr(institution, "last_payment_date", None) is not None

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
        "selected_tier": plan_name,
        "included_quota_docs": quota_docs,
        "included_text": "No limit" if quota_docs is None else f"{quota_docs:,} documents",
        "amount_due_rwf": amount_due_rwf,
        "amount_due_formatted": f"{amount_due_rwf:,} RWF",
        "billing_period": f"{period_days} days from the day the payment is confirmed",
        "paid": paid,
        "paid_on": institution.last_payment_date.strftime("%Y-%m-%d") if paid else None,
        "payment_reference": (institution.momo_transaction_reference or "") if paid else "",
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


def generate_invoice_html(institution: Institution, plan: SubscriptionPlan | None = None) -> str:
    """Generate HTML rendering of the invoice.

    Raises HTTP 503 if company billing details are not configured.
    """
    inv = generate_institution_invoice_data(institution, plan)
    comp = {key: escape(str(value), quote=True) for key, value in inv["company_billing_info"].items()}
    inv = {key: escape(value, quote=True) if isinstance(value, str) else value for key, value in inv.items()}
    if inv["paid"]:
        reference = f" Reference: <code>{inv['payment_reference']}</code>." if inv["payment_reference"] else ""
        total_label = "Total paid"
        closing = f"""<div class="paid"><strong>Paid on {inv['paid_on']}.</strong>{reference} Nothing more is due for this month.</div>"""
    else:
        total_label = "Total amount due"
        closing = f"""<div class="instructions">
            <h4 style="margin: 0 0 10px 0; color: #92400e;">How to pay</h4>
            <div>1. Send <strong>{inv['amount_due_formatted']}</strong> to MoMo Pay code <code>{comp['momo_pay_code']}</code>, or to bank account <code>{comp['bank_account']}</code>.</div>
            <div>2. Write your institution code <strong>{inv['institution_code']}</strong> in the payment note.</div>
            <div>3. On the Billing page, send us the payment reference. Your plan starts when we confirm the payment.</div>
        </div>"""

    return f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>Invoice {inv['invoice_number']}</title>
    <style>
        body {{ font-family: 'Segoe UI', Arial, sans-serif; background: #f8fafc; color: #0f172a; padding: 40px; }}
        .invoice-box {{ max-width: 800px; margin: auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 40px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); }}
        .header {{ display: flex; justify-content: space-between; border-bottom: 2px solid #0a5fa3; padding-bottom: 20px; margin-bottom: 30px; }}
        .company-title {{ font-size: 24px; font-weight: bold; color: #0a5fa3; }}
        .badge-placeholder {{ background: #fef3c7; color: #92400e; border: 1px solid #fde68a; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: bold; }}
        .table {{ width: 100%; border-collapse: collapse; margin: 20px 0; }}
        .table th, .table td {{ padding: 12px; text-align: left; border-bottom: 1px solid #e2e8f0; }}
        .table th {{ background: #f1f5f9; color: #475569; }}
        .total-box {{ background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 20px; text-align: right; margin-top: 20px; }}
        .instructions {{ background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 20px; margin-top: 30px; font-size: 13px; line-height: 1.6; }}
        .paid {{ background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; border-radius: 8px; padding: 20px; margin-top: 30px; font-size: 14px; }}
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
                    <th>Included</th>
                    <th>Period</th>
                    <th style="text-align: right;">Amount (RWF)</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td><strong>DDVS monthly plan: {inv['selected_tier']}</strong></td>
                    <td>{inv['included_text']}</td>
                    <td>{inv['billing_period']}</td>
                    <td style="text-align: right; font-weight: bold;">{inv['amount_due_formatted']}</td>
                </tr>
            </tbody>
        </table>

        <div class="total-box">
            <span style="font-size: 14px; color: #475569;">{total_label}: </span>
            <strong style="font-size: 22px; color: #0a5fa3; margin-left: 10px;">{inv['amount_due_formatted']}</strong>
        </div>

        {closing}
    </div>
</body>
</html>"""
