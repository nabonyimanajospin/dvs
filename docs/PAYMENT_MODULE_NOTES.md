# DDVS Phase One Payment, Trial & Billing Module Notes

> **Document Version**: 2.0 — Final Specification & Trial Expiry Flow Implementation
> **Date**: September 1, 2026. **Corrected**: December 27, 2026 (roles, card payment, invoices, monthly billing)

---

## 1. Core System Integrity & Non-Negotiable Guardrails

As mandated by Section 0 of the DDVS specification, the following core features remain **100% untouched, un-refactored, and freely accessible**:

1. **Ed25519 Cryptographic Signing & Verification**: Core keypair generation, document signature embedding, and public verification endpoints remain completely unchanged.
2. **SHA-256 Document Hashing**: Verification payload generation and integrity hashing are preserved.
3. **Public Verification Page**: Public verification of any previously issued document is **NEVER** blocked by billing status, trial expiry, or unpaid subscriptions.
4. **Multi-Tenant Data Model**: Tenant isolation per institution code and UUID remains enforced.
5. **Four-Role RBAC System**: Permissions (`super_admin`, `institution_admin`, `registrar`, `auditor`) are strictly reused.
6. **Chained Audit Logs**: Every status change (`payment_claim_submitted`, `payment_mark_paid`, `payment_claim_rejected`, `billing_trial_paused`, `billing_trial_resumed`) writes an immutable record via `write_audit_log`.

---

## 2. Centralized Placeholders (Single Source of Truth)

All business credentials that are not yet finalized are centralized in [`app/core/billing_config.py`](../dvs-backend/app/core/billing_config.py):

- **Company Name**: `[COMPANY_NAME_PENDING]`
- **Company TIN**: `[COMPANY_TIN_PENDING]`
- **MoMo Merchant Pay Code**: `[MOMO_NUMBER_PENDING — DO NOT SEND YET]`
- **Bank Account Number**: `[BANK_ACCOUNT_PENDING]`

---

## 3. Explicitly Deferred & Out-of-Scope Items (Phase Two Register)

The following items are **explicitly deferred** to Phase Two and are documented here for future engineering teams:

1. **Card payment**: the Stripe code is complete (checkout, signed webhook, activation) and covered by `tests/test_stripe_payments.py`, but it is switched off and was never used with a real key. Stripe does not accept Rwandan companies today, so another processor may be needed.
2. **Automated MoMo Telephony API**: Live MTN MoMo API push USSD prompts. (Current Phase One relies on manual self-reporting and superadmin reference verification).
3. **EBM / RRA Tax Compliance Integration**: Rwanda Revenue Authority Electronic Billing Machine (EBM) API integration.
4. **VAT Calculation & Legal Tax Invoicing**: Automatic tax identification parsing.
5. **Automated Bank Statement Reconciliation**: Automatic MT940 or bank API statement polling.
6. **Self-Service Phone Call Ticket System**: Phone call payment confirmations rely on manual superadmin cross-referencing against MoMo statements; there is no in-system telephony ticket system.
7. **Automated Account Suspension**: Existing issued documents are never revoked or suspended due to unpaid billing.

---

## 4. Operational & Architecture Mechanics

### A. Dual-Condition Trial Expiry & Grace Period
- **Trial Duration & Quota**: Default 90 days or 150 documents.
- **Issuance Blocking**: Trial expiry blocks **NEW document issuance ONLY**.
- **Grace Window Distinction**: The 7-day grace window does **NOT** provide extra free issuance days. Document issuance is paused **immediately** upon trial expiry (Day 90 or 150 docs reached). The grace period exists solely to allow institutions 7 days to evaluate tier options before their default tier selection is finalized.

### B. Self-Reported Payment Claim & Superadmin Unlock Flow
- **Claim Submission**: When an institution self-reports a MoMo transaction reference via `POST /api/v1/institutions/claim-payment`, `paid_status` transitions to `payment_claimed`.
- **Issuance Status During Claim**: Document issuance remains paused while `paid_status == "payment_claimed"`.
- **Superadmin Verification**: The superadmin reviews the self-reported claim in the **"Awaiting Verification"** queue on the superadmin console (`AdminBillingTab.tsx`).
- **Instant Unlock**: When the superadmin clicks **"Confirm Payment"** (`POST /api/v1/admin/payments/confirm`), `paid_status -> paid`, `billing_status -> active_paid`, an audit log is written, and document issuance is **immediately and automatically unblocked**.
- **UI Heartbeat**: `TrialExpiryBanner.tsx` implements a 15-second background polling heartbeat checking `/auth/me`. The moment payment is confirmed by superadmin, the UI automatically hides the banner and shows a success toast without requiring a manual page refresh!

---

## 5. How billing works today

* Plans are **monthly**: 30 days from the moment the platform administrator confirms the payment. A yearly choice is refused.
* The **invoice** shows the plan's current monthly price and document count. Until 2026-12-27 it wrongly showed the yearly launch price.
* One payment reference buys one period. Recording it a second time is refused.
* The answer to "has this institution paid?" is kept in two places; the proposal to make it one is in [BILLING-SOURCE-OF-TRUTH.md](BILLING-SOURCE-OF-TRUTH.md).

The whole flow (report, refuse, report again, confirm, unlock, invoice) is tested over the API in `dvs-backend/tests/test_manual_payment_flow.py`.
