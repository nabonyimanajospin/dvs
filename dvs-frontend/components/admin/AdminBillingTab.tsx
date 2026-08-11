"use client";

import { useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import {
  adminAssignPlan,
  formatMoney,
  getAdminBillingOverview,
  type AdminBillingOverview,
} from "@/lib/services/billing";
import { showToast } from "@/lib/toast";

export default function AdminBillingTab() {
  const [data, setData] = useState<AdminBillingOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      setData(await getAdminBillingOverview());
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load billing", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handlePlanChange(institutionId: string, planSlug: string) {
    setSavingId(institutionId);
    try {
      await adminAssignPlan(institutionId, {
        plan_slug: planSlug,
        is_comped: true,
        comp_reason: "Early access — no charges during pilot",
      });
      showToast("Plan updated.", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed", "error");
    } finally {
      setSavingId(null);
    }
  }

  if (loading) return <div className="mt-4"><TableSkeleton rows={5} /></div>;
  if (!data) return null;

  return (
    <div className="card">
      <PageHeader
        title="Billing & Subscriptions"
        subtitle="All institutions are free during early access. Structure is ready for paid plans later."
      />

      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        {data.global_message}
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {data.plans.map((plan) => (
          <div key={plan.slug} className="rounded-xl border border-slate-200 p-4 text-sm">
            <p className="font-bold text-slate-900">{plan.name}</p>
            <p className="mt-1 text-lg font-semibold text-brand-700">
              {formatMoney(plan.price_monthly_cents, plan.currency)}
            </p>
            <p className="mt-2 text-xs text-slate-500">{plan.description}</p>
          </div>
        ))}
      </div>

      <div className="mt-8 overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-500">
            <tr>
              <th className="py-3 pr-4 font-medium">Institution</th>
              <th className="py-3 pr-4 font-medium">Plan</th>
              <th className="py-3 pr-4 font-medium">Effective price</th>
              <th className="py-3 pr-4 font-medium">Docs (month)</th>
              <th className="py-3 pr-4 font-medium">Change plan</th>
            </tr>
          </thead>
          <tbody>
            {data.institutions.map((row) => (
              <tr key={row.institution_id} className="border-b border-slate-100 last:border-b-0">
                <td className="py-3 pr-4">
                  <p className="font-medium text-slate-800">{row.institution_name}</p>
                  <p className="font-mono text-xs text-slate-400">{row.institution_code}</p>
                </td>
                <td className="py-3 pr-4 text-slate-700">{row.plan_name}</td>
                <td className="py-3 pr-4">
                  {formatMoney(row.effective_price_monthly_cents, "RWF")}
                  {row.is_comped && (
                    <span className="ml-1 text-[10px] text-emerald-600">(comped)</span>
                  )}
                </td>
                <td className="py-3 pr-4 text-slate-600">{row.usage.documents_this_month}</td>
                <td className="py-3 pr-4">
                  <select
                    className="input py-1.5 text-xs w-full max-w-[140px]"
                    value={row.plan_slug}
                    disabled={savingId === row.institution_id}
                    onChange={(e) => void handlePlanChange(row.institution_id, e.target.value)}
                  >
                    {data.plans.filter((p) => p.is_selectable || p.slug === row.plan_slug).map((p) => (
                      <option key={p.slug} value={p.slug}>{p.name}</option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
