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
  card_payments_ready: boolean;
  manual_payments_ready: boolean;
  payment_provider: string | null;
  publishable_key: string | null;
  accepted_methods: string[];
  manual_payment_instructions: string;
  subscription: {
    status: string;
    is_comped: boolean;
    comp_reason: string | null;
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

/** Format catalog/list money. Cents → major units. */
export function formatMoney(cents: number, currency: string): string {
  if (cents === 0) return "$0";
  const amount = cents / 100;
  if (currency === "USD") {
    return `$${amount.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
  }
  return `${amount.toLocaleString()} ${currency}`;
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
    case "stripe":
      return "Card (Stripe)";
    default:
      return method.replace(/_/g, " ");
  }
}

export function formatPriceLine(cents: number, currency: string, interval = "month"): string {
  const money = formatMoney(cents, currency);
  if (cents === 0) return `${money} / ${interval}`;
  return `${money} / ${interval}`;
}

export async function getInstitutionBilling(): Promise<InstitutionBilling> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionBilling>>("/institutions/billing");
  if (!res.success) throw new Error(res.error?.message || "Failed to load billing");
  return res.data;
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
