"use client";

import { useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import {
  adminAssignPlan,
  adminRecordPayment,
  formatMoney,
  formatPriceLine,
  getAdminBillingOverview,
  getAdminFinanceSummary,
  type AdminBillingOverview,
  type AdminFinanceSummary,
  type BillingPlan,
} from "@/lib/services/billing";
import { showToast } from "@/lib/toast";

function CheckIcon() {
  return (
    <svg className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M3.5 8.5 6.5 11.5 12.5 4.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CatalogCard({ plan, freeNow }: { plan: BillingPlan; freeNow: boolean }) {
  return (
    <div className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-[10px] font-bold uppercase tracking-widest text-brand-600">
        {plan.badge || plan.name}
      </p>
      <h3 className="mt-1 font-bold text-slate-900">{plan.name}</h3>
      <p className="mt-3 text-2xl font-extrabold text-slate-900">{freeNow ? "$0" : formatMoney(plan.effective_price_monthly_cents, plan.currency)}</p>
      <p className="text-xs text-slate-500">
        {freeNow
          ? `Free now · list ${formatPriceLine(plan.list_price_monthly_cents, plan.currency)}`
          : formatPriceLine(plan.effective_price_monthly_cents, plan.currency)}
      </p>
      <ul className="mt-3 space-y-1.5 flex-1">
        {(plan.features || []).slice(0, 4).map((f) => (
          <li key={f.key || f.label} className="flex gap-1.5 text-xs text-slate-600">
            <CheckIcon />
            <span>{f.label}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[10px] text-slate-400">
        Period {plan.period_days} days · {plan.document_limit_monthly ?? "∞"} docs/mo
      </p>
    </div>
  );
}

export default function AdminBillingTab() {
  const [data, setData] = useState<AdminBillingOverview | null>(null);
  const [finance, setFinance] = useState<AdminFinanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [paymentForm, setPaymentForm] = useState<{
    institutionId: string;
    planSlug: string;
    paymentMethod: "cash" | "bank_transfer" | "mobile_money";
    reference: string;
    notes: string;
  } | null>(null);
  const [query, setQuery] = useState("");

  async function load() {
    setLoading(true);
    try {
      const [billing, fin] = await Promise.all([getAdminBillingOverview(), getAdminFinanceSummary()]);
      setData(billing);
      setFinance(fin);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load billing", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    if (!q) return data.institutions;
    return data.institutions.filter(
      (row) =>
        row.institution_name.toLowerCase().includes(q) ||
        row.institution_code.toLowerCase().includes(q) ||
        row.plan_name.toLowerCase().includes(q),
    );
  }, [data, query]);

  async function handlePlanChange(institutionId: string, planSlug: string) {
    setSavingId(institutionId);
    try {
      await adminAssignPlan(institutionId, {
        plan_slug: planSlug,
        is_comped: true,
        comp_reason: "Early access — DDVS is free for institutions right now",
      });
      showToast("Plan template updated (still free / no charge).", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed", "error");
    } finally {
      setSavingId(null);
    }
  }

  async function handleRecordPayment() {
    if (!paymentForm) return;
    if (paymentForm.reference.trim().length < 3) {
      showToast("Enter a payment reference (receipt or transaction ID).", "error");
      return;
    }
    setRecordingId(paymentForm.institutionId);
    try {
      await adminRecordPayment(paymentForm.institutionId, {
        plan_slug: paymentForm.planSlug,
        payment_method: paymentForm.paymentMethod,
        provider_reference: paymentForm.reference.trim(),
        notes: paymentForm.notes.trim() || undefined,
      });
      showToast("Payment recorded and plan activated.", "success");
      setPaymentForm(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not record payment", "error");
    } finally {
      setRecordingId(null);
    }
  }

  if (loading) {
    return (
      <div className="mt-4">
        <TableSkeleton rows={5} />
      </div>
    );
  }
  if (!data) return null;

  const freeNow = data.is_free_now ?? !data.billing_enabled;

  return (
    <div className="space-y-6">
      <div className="card">
        <PageHeader
          title="Billing & Subscriptions"
          subtitle="Catalog, per-institution plan assignment, and period readiness for future charging."
        />

        <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900">
          <p className="font-semibold">
            {data.billing_enabled ? "Billing is enabled" : "System-wide: free early access ($0)"}
          </p>
          <p className="mt-1 text-emerald-800/90">{data.global_message}</p>
          {data.billing_enabled && (
            <p className="mt-2 text-xs text-emerald-800">
              Record cash, bank transfer, or mobile-money payments below. Card payments use Stripe when configured.
            </p>
          )}
        </div>

        {finance && (
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Total collected</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {formatMoney(finance.total_paid_cents, finance.currency)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Waived (early access)</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {formatMoney(finance.total_waived_cents, finance.currency)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Payment events</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{finance.total_payments}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Active paid subs</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{finance.active_paid_subscriptions}</p>
            </div>
          </div>
        )}

        {finance && finance.recent_payments.length > 0 && (
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-bold text-slate-800 mb-3">Recent payments</h3>
            <ul className="divide-y divide-slate-100 text-sm">
              {finance.recent_payments.slice(0, 8).map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span className="text-slate-700">
                    {p.institution_name} — {p.description}
                  </span>
                  <span className="text-slate-500 shrink-0">
                    {formatMoney(p.amount_cents, p.currency)} · {p.status} ·{" "}
                    {new Date(p.created_at).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {data.plans.map((plan) => (
            <CatalogCard key={plan.slug} plan={plan} freeNow={freeNow} />
          ))}
        </div>
      </div>

      <div className="card">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Institutions</h3>
            <p className="text-sm text-slate-500">
              Assign a plan template per institution. Charges stay $0 until billing is enabled.
            </p>
          </div>
          <input
            className="input max-w-xs text-sm"
            placeholder="Search institution or plan…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {/* Mobile cards (< sm) */}
        <div className="mt-4 space-y-3 sm:hidden">
          {filtered.map((row) => (
            <div key={row.institution_id} className="mobile-card space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900 text-sm">{row.institution_name}</p>
                  <p className="font-mono text-xs text-slate-400">{row.institution_code}</p>
                </div>
                <span className="badge badge-slate text-[10px]">
                  {row.institution_status}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs border-t border-slate-100 pt-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Current Plan</p>
                  <p className="font-semibold text-slate-800">{row.plan_name}</p>
                  {row.is_comped && (
                    <span className="inline-block rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                      COMPED
                    </span>
                  )}
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Effective Price</p>
                  <p className="font-semibold text-slate-900">
                    {formatMoney(row.effective_price_monthly_cents, row.currency || "USD")}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Usage</p>
                  <p className="text-slate-700">{row.usage.documents_this_month} docs/mo</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Period</p>
                  <p className="text-slate-700">{row.period_end ? `${row.days_remaining ?? 0} days left` : "Complimentary"}</p>
                </div>
              </div>

              <div className="pt-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Change Plan
                </label>
                <select
                  className="input py-1.5 text-xs w-full"
                  value={row.plan_slug}
                  disabled={savingId === row.institution_id}
                  onChange={(e) => void handlePlanChange(row.institution_id, e.target.value)}
                >
                  {data.plans.map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {p.name} ({formatMoney(p.list_price_monthly_cents, p.currency)})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
          {filtered.length === 0 && (
            <p className="py-8 text-center text-xs text-slate-500">No institutions match your search.</p>
          )}
        </div>

        {/* Desktop table (sm+) */}
        <div className="mt-4 hidden overflow-x-auto sm:block">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-3 pr-4 font-medium">Institution</th>
                <th className="py-3 pr-4 font-medium">Plan</th>
                <th className="py-3 pr-4 font-medium">Price</th>
                <th className="py-3 pr-4 font-medium">Period</th>
                <th className="py-3 pr-4 font-medium">Usage</th>
                <th className="py-3 pr-4 font-medium">Assign plan</th>
                {data.billing_enabled && <th className="py-3 pr-4 font-medium">Record payment</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.institution_id} className="border-b border-slate-100 last:border-b-0 align-top">
                  <td className="py-3 pr-4">
                    <p className="font-medium text-slate-800">{row.institution_name}</p>
                    <p className="font-mono text-xs text-slate-400">{row.institution_code}</p>
                    <p className="mt-1 text-[10px] uppercase tracking-wide text-slate-400">
                      {row.institution_status} · sub {row.subscription_status}
                    </p>
                  </td>
                  <td className="py-3 pr-4">
                    <p className="font-medium text-slate-800">{row.plan_name}</p>
                    {row.is_comped && (
                      <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        FREE / COMPED
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-4">
                    <p className="font-semibold text-slate-900">
                      {formatMoney(row.effective_price_monthly_cents, row.currency || "USD")}
                    </p>
                    <p className="text-xs text-slate-400">
                      list {formatMoney(row.list_price_monthly_cents, row.currency || "USD")}/mo
                    </p>
                  </td>
                  <td className="py-3 pr-4 text-xs text-slate-600">
                    {row.period_end ? (
                      <>
                        <p>Ends {new Date(row.period_end).toLocaleDateString()}</p>
                        <p className="text-slate-400">{row.days_remaining ?? 0} days left</p>
                      </>
                    ) : (
                      <p className="text-emerald-700 font-medium">No expiry (complimentary)</p>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-xs text-slate-600">
                    <p>{row.usage.documents_this_month} docs this month</p>
                    <p>{row.usage.users_total} users</p>
                  </td>
                  <td className="py-3 pr-4">
                    <select
                      className="input py-1.5 text-xs w-full min-w-[140px]"
                      value={row.plan_slug}
                      disabled={savingId === row.institution_id}
                      onChange={(e) => void handlePlanChange(row.institution_id, e.target.value)}
                    >
                      {data.plans.map((p) => (
                        <option key={p.slug} value={p.slug}>
                          {p.name} ({formatMoney(p.list_price_monthly_cents, p.currency)})
                        </option>
                      ))}
                    </select>
                  </td>
                  {data.billing_enabled && (
                    <td className="py-3 pr-4">
                      {paymentForm?.institutionId === row.institution_id ? (
                        <div className="min-w-[220px] space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                          <select
                            className="input py-1.5 text-xs w-full"
                            value={paymentForm.planSlug}
                            onChange={(e) =>
                              setPaymentForm((f) => (f ? { ...f, planSlug: e.target.value } : f))
                            }
                          >
                            {data.plans
                              .filter((p) => p.slug !== "free" && p.slug !== "enterprise")
                              .map((p) => (
                                <option key={p.slug} value={p.slug}>
                                  {p.name} ({formatMoney(p.list_price_monthly_cents, p.currency)})
                                </option>
                              ))}
                          </select>
                          <select
                            className="input py-1.5 text-xs w-full"
                            value={paymentForm.paymentMethod}
                            onChange={(e) =>
                              setPaymentForm((f) =>
                                f
                                  ? {
                                      ...f,
                                      paymentMethod: e.target.value as
                                        | "cash"
                                        | "bank_transfer"
                                        | "mobile_money",
                                    }
                                  : f,
                              )
                            }
                          >
                            <option value="cash">Cash</option>
                            <option value="bank_transfer">Bank transfer</option>
                            <option value="mobile_money">Mobile money</option>
                          </select>
                          <input
                            className="input py-1.5 text-xs w-full"
                            placeholder="Receipt / transaction reference"
                            value={paymentForm.reference}
                            onChange={(e) =>
                              setPaymentForm((f) => (f ? { ...f, reference: e.target.value } : f))
                            }
                          />
                          <input
                            className="input py-1.5 text-xs w-full"
                            placeholder="Notes (optional)"
                            value={paymentForm.notes}
                            onChange={(e) =>
                              setPaymentForm((f) => (f ? { ...f, notes: e.target.value } : f))
                            }
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              className="btn btn-primary text-xs py-1.5 flex-1"
                              disabled={recordingId === row.institution_id}
                              onClick={() => void handleRecordPayment()}
                            >
                              {recordingId === row.institution_id ? "Saving…" : "Confirm paid"}
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline text-xs py-1.5"
                              onClick={() => setPaymentForm(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-outline text-xs py-1.5"
                          onClick={() =>
                            setPaymentForm({
                              institutionId: row.institution_id,
                              planSlug: row.plan_slug === "free" ? "starter" : row.plan_slug,
                              paymentMethod: "cash",
                              reference: "",
                              notes: "",
                            })
                          }
                        >
                          Record payment
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={data.billing_enabled ? 7 : 6} className="py-8 text-center text-slate-500">
                    No institutions match your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
