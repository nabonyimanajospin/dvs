import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";

export type BillingPlan = {
  slug: string;
  name: string;
  description: string;
  price_monthly_cents: number;
  currency: string;
  document_limit_monthly: number | null;
  user_limit: number | null;
  is_selectable: boolean;
};

export type InstitutionBilling = {
  billing_enabled: boolean;
  charges_apply: boolean;
  subscription: {
    status: string;
    is_comped: boolean;
    comp_reason: string | null;
    started_at: string | null;
    current_period_start: string | null;
    current_period_end: string | null;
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
    created_at: string;
  }[];
};

export type AdminBillingOverview = {
  billing_enabled: boolean;
  global_message: string;
  plans: BillingPlan[];
  institutions: {
    institution_id: string;
    institution_name: string;
    institution_code: string;
    institution_status: string;
    plan_slug: string;
    plan_name: string;
    effective_price_monthly_cents: number;
    is_comped: boolean;
    subscription_status: string;
    usage: InstitutionBilling["usage"];
  }[];
};

export function formatMoney(cents: number, currency: string): string {
  if (cents === 0) return "Free";
  const amount = cents / 100;
  return `${amount.toLocaleString()} ${currency}/mo`;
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
