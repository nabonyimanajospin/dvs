import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";

export type BillingPlanFeature = {
  key: string;
  label: string;
  included: boolean;
};

export type BillingPlan = {
  slug: string;
  name: string;
  description: string;
  badge: string | null;
  features: BillingPlanFeature[];
  cta_label: string;
  billing_interval: string;
  period_days: number;
  trial_days: number;
  price_monthly_cents: number;
  list_price_monthly_cents: number;
  effective_price_monthly_cents: number;
  // RWF pricing (the real prices)
  price_annual_rwf: number;
  price_monthly_rwf: number;
  effective_annual_rwf: number;
  effective_monthly_rwf: number;
  overage_per_doc_rwf: number;
  currency: string;
  document_limit_monthly: number | null;
  user_limit: number | null;
  is_selectable: boolean;
  is_public: boolean;
};

export type InstitutionBilling = {
  billing_enabled: boolean;
  charges_apply: boolean;
  is_free_now: boolean;
  is_on_paid_plan: boolean;
  is_comped_paid: boolean;
  card_payments_ready: boolean;
  manual_payments_ready: boolean;
  payment_provider: string | null;
  publishable_key: string | null;
  accepted_methods: string[];
  manual_payment_instructions: string;
  manual_payment_recipient?: string | null;
  manual_payment_number?: string | null;
  manual_payment_bank_account?: string | null;
  institution?: {
    name: string;
    code: string;
    billing_status?: string;
    paid_status?: string;
    selected_tier?: string;
    payment_claim_interval?: "monthly" | "annual";
    trial_start_date?: string | null;
    trial_end_date?: string | null;
    trial_doc_quota?: number;
    docs_issued_count?: number;
    trial_paused?: boolean;
    trial_paused_at?: string | null;
    payment_claim_reference?: string | null;
    payment_claim_submitted_at?: string | null;
    payment_rejection_reason?: string | null;
    payment_confirmed_at?: string | null;
  };
  subscription: {
    status: string;
    is_comped: boolean;
    comp_reason: string | null;
    comp_end_date?: string | null;
    started_at: string | null;
    current_period_start: string | null;
    current_period_end: string | null;
    days_remaining: number | null;
    expires: boolean;
  };
  plan: BillingPlan;
  effective_price_monthly_cents: number;
  display_message: string;
  usage: {
    documents_this_month: number;
    /** This period's limit: the plan's own, plus documents carried over from an early renewal. */
    document_limit?: number | null;
    carried_documents?: number;
    documents_total: number;
    users_total: number;
  };
  available_plans: BillingPlan[];
  billing_history: {
    id: string;
    amount_cents: number;
    currency: string;
    status: string;
    description: string;
    payment_provider?: string | null;
    provider_reference?: string | null;
    created_at: string;
  }[];
};

export type PlanCheckoutResult = {
  mode: "card" | "waived" | "manual";
  checkout_url?: string;
  session_id?: string;
  billing_record_id?: string;
  billing?: InstitutionBilling;
  message?: string;
  card_payments_ready: boolean;
  manual_payments_ready: boolean;
  payment_provider: string | null;
  publishable_key: string | null;
  accepted_methods: string[];
  manual_payment_instructions?: string;
};

export type AdminBillingOverview = {
  billing_enabled: boolean;
  is_free_now: boolean;
  global_message: string;
  plans: BillingPlan[];
  institutions: {
    institution_id: string;
    institution_name: string;
    institution_code: string;
    institution_status: string;
    plan_slug: string;
    plan_name: string;
    list_price_monthly_cents: number;
    currency: string;
    effective_price_monthly_cents: number;
    is_comped: boolean;
    comp_reason: string | null;
    subscription_status: string;
    period_start: string | null;
    period_end: string | null;
    days_remaining: number | null;
    usage: InstitutionBilling["usage"];
  }[];
};

/** Format a whole-number RWF amount (not cents) for display. */
export function formatRwf(amount: number): string {
  if (amount === 0) return "Free";
  return `${amount.toLocaleString()} RWF`;
}

/** Format catalog/list money. For RWF plans amount is a whole integer (not cents). */
export function formatMoney(amount: number, currency: string): string {
  if (amount === 0) return currency === "RWF" ? "Free" : "$0";
  if (currency === "RWF") {
    return `${amount.toLocaleString()} RWF`;
  }
  // Legacy USD-cents path
  const dollars = amount / 100;
  return `$${dollars.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

export function formatPaymentMethod(method: string): string {
  switch (method) {
    case "card":
      return "Card";
    case "cash":
      return "Cash";
    case "bank_transfer":
      return "Bank transfer";
    case "mobile_money":
      return "Mobile money";
    case "momo_personal":
      return "MoMo Pay";
    case "stripe":
      return "Card (Stripe)";
    default:
      return method.replace(/_/g, " ");
  }
}

export function formatPriceLine(amount: number, currency: string, interval = "month"): string {
  const money = formatMoney(amount, currency);
  if (amount === 0) return money;
  return `${money} / ${interval}`;
}

export async function getInstitutionBilling(signal?: AbortSignal): Promise<InstitutionBilling> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionBilling>>("/institutions/billing", { signal });
  if (!res.success) throw new Error(res.error?.message || "Failed to load billing");
  return res.data;
}

export type PricingTier = {
  id: string;
  tier_key: string;
  name: string;
  description: string;
  price_rwf_monthly?: number;
  price_rwf_annual: number;
  doc_quota_monthly?: number;
  doc_quota_annual: number;
  overage_per_doc_rwf: number;
};

export async function getPricingTiers(signal?: AbortSignal): Promise<PricingTier[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ items: PricingTier[] }>>(
    "/institutions/pricing-tiers", { signal },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to load pricing options");
  if (!res.data.items.length) throw new Error("No plans are currently available. Please contact DDVS support.");
  return res.data.items;
}

export async function submitPaymentClaim(payload: {
  selected_tier: string;
  selected_interval: "monthly" | "annual";
  momo_reference: string;
  payer_name: string;
  note?: string;
}): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<unknown>>("/institutions/claim-payment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to submit payment notice");
}

export async function rejectAdminPaymentClaim(institutionId: string, reason: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<unknown>>("/admin/payments/reject", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ institution_id: institutionId, rejection_reason: reason }),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to reject payment notice");
}

export async function getAdminBillingOverview(): Promise<AdminBillingOverview> {
  const res = await apiFetchWithAuth<ApiEnvelope<AdminBillingOverview>>("/admin/billing");
  if (!res.success) throw new Error(res.error?.message || "Failed to load billing overview");
  return res.data;
}

export async function adminAssignPlan(
  institutionId: string,
  payload: { plan_slug: string; is_comped?: boolean; comp_reason?: string },
): Promise<InstitutionBilling> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionBilling>>(
    `/admin/billing/institutions/${institutionId}/plan`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to update plan");
  return res.data;
}

export type AdminFinanceSummary = {
  billing_enabled: boolean;
  total_paid_cents: number;
  total_waived_cents: number;
  total_payments: number;
  active_paid_subscriptions: number;
  currency: string;
  by_institution: {
    institution_id: string;
    institution_name: string;
    institution_code: string;
    total_paid_cents: number;
    total_waived_cents: number;
    payment_count: number;
    last_payment_at: string | null;
  }[];
  recent_payments: {
    id: string;
    institution_id: string;
    institution_name: string;
    amount_cents: number;
    currency: string;
    status: string;
    description: string;
    created_at: string;
  }[];
};

export async function getAdminFinanceSummary(): Promise<AdminFinanceSummary> {
  const res = await apiFetchWithAuth<ApiEnvelope<AdminFinanceSummary>>("/admin/billing/finance");
  if (!res.success) throw new Error(res.error?.message || "Failed to load finance summary");
  return res.data;
}

export async function adminRecordPayment(
  institutionId: string,
  payload: {
    plan_slug: string;
    payment_method: "cash" | "bank_transfer" | "mobile_money";
    provider_reference: string;
    amount_cents?: number;
    notes?: string;
  },
): Promise<InstitutionBilling> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionBilling>>(
    `/admin/billing/institutions/${institutionId}/record-payment`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to record payment");
  return res.data;
}

export async function subscribeInstitutionPlan(planSlug: string): Promise<PlanCheckoutResult> {
  const res = await apiFetchWithAuth<ApiEnvelope<PlanCheckoutResult>>("/institutions/billing/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan_slug: planSlug }),
  });
  if (!res.success) throw new Error(res.error?.message || "Subscription failed");
  return res.data;
}

export async function confirmBillingPayment(sessionId: string): Promise<InstitutionBilling> {
  const q = encodeURIComponent(sessionId);
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string; billing: InstitutionBilling }>>(
    `/institutions/billing/confirm?session_id=${q}`,
    { method: "POST" },
  );
  if (!res.success) throw new Error(res.error?.message || "Payment confirmation failed");
  return res.data.billing;
}

export async function adminUpdatePlan(
  planSlug: string,
  payload: { monthly_price_rwf?: number; document_limit_monthly?: number; user_limit?: number; description?: string; is_selectable?: boolean },
): Promise<BillingPlan> {
  const res = await apiFetchWithAuth<ApiEnvelope<BillingPlan>>(`/admin/billing/plans/${encodeURIComponent(planSlug)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to update the plan");
  return res.data;
}
