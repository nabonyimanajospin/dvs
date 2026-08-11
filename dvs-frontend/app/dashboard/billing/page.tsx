"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { formatMoney, getInstitutionBilling, type InstitutionBilling } from "@/lib/services/billing";
import { showToast } from "@/lib/toast";

function UsageBar({ used, limit, label }: { used: number; limit: number | null; label: string }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-xs text-slate-600 mb-1">
        <span>{label}</span>
        <span>{limit ? `${used} / ${limit}` : `${used} (unlimited)`}</span>
      </div>
      {limit ? (
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      ) : (
        <p className="text-xs text-slate-400">No limit on current plan</p>
      )}
    </div>
  );
}

export default function InstitutionBillingPage() {
  const { user } = useDashboardAuth();
  const [data, setData] = useState<InstitutionBilling | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (user.role !== "institution_admin") return;
    async function load() {
      try {
        setData(await getInstitutionBilling());
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to load billing", "error");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [user.role]);

  if (user.role !== "institution_admin") {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center text-sm text-slate-600">
          Billing is managed by your institution administrator.
          <Link href="/dashboard" className="btn btn-outline mt-4 inline-block">Back</Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="container-page">
        <div className="mx-auto max-w-2xl"><CardSkeleton /></div>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-2xl space-y-4">
        <Link href="/dashboard" className="text-sm text-slate-500 hover:text-brand-700">← Dashboard</Link>

        <div className="card">
          <PageHeader title="Plan & Billing" subtitle="Subscription and usage for your institution." />

          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            {data.display_message}
          </div>

          <div className="mt-6 rounded-2xl border-2 border-brand-200 bg-brand-50/50 p-5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-brand-600">Current plan</p>
            <h2 className="mt-1 text-xl font-bold text-brand-900">{data.plan.name}</h2>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">
              {formatMoney(data.effective_price_monthly_cents, data.plan.currency)}
            </p>
            <p className="mt-2 text-sm text-slate-600">{data.plan.description}</p>
            {data.subscription.is_comped && data.subscription.comp_reason && (
              <p className="mt-3 text-xs text-emerald-700 font-medium">✓ {data.subscription.comp_reason}</p>
            )}
          </div>

          <div className="mt-6 space-y-4">
            <p className="text-sm font-semibold text-slate-700">Usage this month</p>
            <UsageBar
              used={data.usage.documents_this_month}
              limit={data.plan.document_limit_monthly}
              label="Documents registered"
            />
            <UsageBar used={data.usage.users_total} limit={data.plan.user_limit} label="Team users" />
          </div>

          <div className="mt-8">
            <p className="text-sm font-semibold text-slate-700 mb-3">All plans (reference)</p>
            <div className="space-y-2">
              {data.available_plans.map((plan) => (
                <div
                  key={plan.slug}
                  className={`rounded-xl border px-4 py-3 text-sm ${
                    plan.slug === data.plan.slug ? "border-brand-300 bg-brand-50/40" : "border-slate-200"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">{plan.name}</span>
                    <span className="text-slate-600">{formatMoney(plan.price_monthly_cents, plan.currency)}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{plan.description}</p>
                  {!plan.is_selectable && plan.slug !== data.plan.slug && (
                    <p className="mt-1 text-[10px] uppercase tracking-wide text-slate-400">Coming when billing goes live</p>
                  )}
                </div>
              ))}
            </div>
          </div>

          {data.billing_history.length > 0 && (
            <div className="mt-8">
              <p className="text-sm font-semibold text-slate-700 mb-2">Billing history</p>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
                {data.billing_history.map((row) => (
                  <li key={row.id} className="flex justify-between gap-2 px-4 py-3">
                    <span className="text-slate-700">{row.description}</span>
                    <span className="shrink-0 text-slate-500">{row.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
