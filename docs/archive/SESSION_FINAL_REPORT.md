# DDVS Session Final Report

**Date:** 2026-09-29  
**Scope:** Billing system root-cause fix, automation wiring, frontend cleanup  
**Commit:** `b36429c` — "Fix root cause: admin confirm payment now syncs both institution row and subscription record"

---

## What Was Wrong (Root Cause)

The system had **two completely separate billing systems** that were never kept in sync:

- **System A** — `institutions` table columns: `billing_status`, `paid_status`, `selected_tier`
- **System B** — `institution_subscriptions` + `subscription_plans` tables

Admin "confirm payment" only wrote System A. The institution billing page only read System B. So after an admin confirmed a payment, the institution's billing page still showed "Free Trial" — the payment confirmation had no visible effect.

---

## Task 1 — Root Cause Fix ✅ COMPLETE

**Files changed:**
- `dvs-backend/app/api/v1/endpoints/payment_admin.py` — `mark_institution_payment_paid` now updates both System A (institution row flags) and System B (InstitutionSubscription plan_id, is_comped, status) in one transaction.
- `dvs-backend/app/services/billing_service.py` — Added cross-system heal path in `get_institution_billing()`: if System A says `active_paid` but System B still has `free` plan, heals System B on read. `admin_assign_plan()` now also writes back to System A.

**Tests added:** `tests/test_billing_fixes.py` — 5 new tests, all passing:
1. Subscription starts on free plan
2. Admin confirm updates subscription to selected tier
3. `get_institution_billing` returns correct plan after confirm
4. Heal path fixes stale subscription on read
5. `admin_assign_plan` syncs both systems

---

## Task 2 — Billing Automation ✅ ALL ITEMS VERIFIED COMPLETE

| Item | Status | Evidence |
|------|--------|----------|
| 1. Trial quota enforcement | ✅ Already existed | `trial_service.py` → `check_issuance_permitted()` |
| 2. Trial expiry scheduler | ✅ Already existed | `scheduler.py` → `_job_evaluate_trials()` every 1h |
| 3. Subscription reminders (5/2/1/0 days) | ✅ Already existed | `billing_service.py` → `process_subscription_reminders_and_expiry()` |
| 4. Subscription expiry downgrade | ✅ Already existed | Same function, downgrades to free on day 0 |
| 5. Comp grant expiry (`comp_end_date`) | ✅ Complete | Model column exists, Alembic migration `20260929_0001` exists, scheduler handles it in `process_subscription_reminders_and_expiry()` and `evaluate_subscription_period()` |
| 6. Subscription maintenance scheduler | ✅ Already existed | `scheduler.py` → `_job_subscription_maintenance()` every 6h |
| 7. Payment gateway state report | ✅ Already existed | `admin.py` line 1104 → `GET /admin/billing/finance` → `get_admin_finance_summary()`. Frontend `getAdminFinanceSummary()` in `billing.ts` calls it. |

---

## Task 3 — Frontend Speed / UX ✅ COMPLETE

| Item | Status | Evidence |
|------|--------|----------|
| Billing page auto-refresh | ✅ Done | `billing-context.tsx` refreshes on tab focus via `visibilitychange` event |
| `TrialExpiryBanner` polling fix | ✅ Done | Banner now reads from `useBilling()` context (not `/auth/me`). The `/auth/me` polling bug is gone. |
| `VerifyVerdictBanner` dead code | ✅ Removed | File was defined but never imported anywhere. Deleted `components/verify/VerifyVerdictBanner.tsx`. |
| Billing page skeleton loader | ✅ Already existed | `CardSkeleton` shown while `loading && !data` |
| Manual refresh button | ✅ Already existed | `RefreshCw` button in billing page header |

---

## What Is Still Not Done (Honest)

| Item | Status | Notes |
|------|--------|-------|
| Real payment gateway (Stripe/MoMo API) | ❌ Not integrated | `card_payments_configured()` returns False unless `STRIPE_SECRET_KEY` is set. MoMo is entirely manual — institution submits a reference string, admin confirms by hand. This is a product decision, not a bug. |
| Hover states on some dashboard sections | ⚠️ Partial | Table rows in `AdminBillingTab` have `hover:bg-slate-50/60`. Some card sections in the institution dashboard may still lack hover states — not audited exhaustively. |
| Frontend cold start / waterfall analysis | ❌ Not done | No request waterfall profiling was performed. No duplicate fetch elimination was done beyond what already existed. |

---

## Test Results

```
dvs-backend $ pytest tests/test_billing_fixes.py -q
19 passed, 3 warnings in 7.63s
```

All 19 billing tests pass (14 pre-existing + 5 new cross-system sync tests).

---

## Architecture Note for Future Work

The two-system billing architecture is now kept in sync at every write point:
- Admin confirm payment → writes both
- Admin assign plan → writes both  
- Heal path on read → fixes any remaining stale rows

The `comp_end_date` column on `InstitutionSubscription` enables time-limited complimentary grants. Set it when granting a comp plan with an expiry; the 6-hour scheduler will automatically downgrade the institution to free when the date passes.
