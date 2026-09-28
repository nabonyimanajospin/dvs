"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import {
  formatMoney,
  formatPaymentMethod,
  getInstitutionBilling,
  type BillingPlan,
  type InstitutionBilling,
} from "@/lib/services/billing";
import { showToast } from "@/lib/toast";
import PricingSelectionModal from "@/components/billing/PricingSelectionModal";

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

function CheckIcon() {
  return (
    <svg className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" viewBox="0 0 16 16" fill="none" aria-hidden>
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

function PlanCard({
  plan,
  currentSlug,
  onSelect,
  selecting,
}: {
  plan: BillingPlan;
  currentSlug: string;
  onSelect?: (slug: string) => void;
  selecting?: string | null;
}) {
  const isCurrent = plan.slug === currentSlug;
  const isFreePlan = plan.slug === "free";
  const isEnterprise = plan.slug === "enterprise";
  const canSelect = !isCurrent && !isFreePlan && !isEnterprise && onSelect;
  const isSelecting = selecting === plan.slug;

  // Use RWF prices (the real prices); fall back gracefully if backend hasn't populated them yet
  const monthlyRwf = plan.price_monthly_rwf ?? 0;
  const annualRwf = plan.price_annual_rwf ?? 0;
  const overage = plan.overage_per_doc_rwf ?? 0;

  return (
    <div
      className={`flex h-full flex-col rounded-2xl border bg-white p-5 shadow-sm ${
        isCurrent ? "border-brand-400 ring-2 ring-brand-100" : "border-slate-200"
      }`}
    >
      {/* Badge row */}
      <div className="min-h-[1.25rem]">
        {plan.badge ? (
          <p className="text-[10px] font-bold uppercase tracking-widest text-brand-600">{plan.badge}</p>
        ) : (
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{plan.name}</p>
        )}
      </div>
      <h3 className="mt-1 text-lg font-bold text-slate-900">{plan.name}</h3>

      {/* Price display */}
      <div className="mt-4">
        {isFreePlan ? (
          <>
            <p className="text-3xl font-extrabold tracking-tight text-emerald-600">Trial</p>
            <p className="mt-1 text-xs text-slate-500">90 days · 150 documents max</p>
          </>
        ) : isEnterprise ? (
          <>
            <p className="text-3xl font-extrabold tracking-tight text-slate-900">Custom</p>
            <p className="mt-1 text-xs text-slate-500">Contact us for pricing</p>
          </>
        ) : (
          <>
            <p className="text-3xl font-extrabold tracking-tight text-slate-900">
              {monthlyRwf.toLocaleString()} RWF
            </p>
            <p className="mt-0.5 text-xs text-slate-500">per month</p>
            {annualRwf > 0 && (
              <p className="mt-1 text-xs font-semibold text-brand-700">
                {annualRwf.toLocaleString()} RWF / year{" "}
                <span className="text-emerald-600">(2 months free)</span>
              </p>
            )}
            {overage > 0 && (
              <p className="mt-1 text-[10px] text-slate-400">{overage} RWF per extra doc</p>
            )}
          </>
        )}
      </div>

      <p className="mt-3 text-sm text-slate-600 leading-relaxed">{plan.description}</p>

      <ul className="mt-5 flex-1 space-y-2.5">
        {(plan.features || []).map((f) => (
          <li key={f.key || f.label} className="flex gap-2 text-sm text-slate-700">
            <CheckIcon />
            <span>{f.label}</span>
          </li>
        ))}
      </ul>

      {/* CTA button */}
      {isEnterprise ? (
        <button
          type="button"
          disabled
          className="mt-6 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-500"
        >
          Contact DDVS admin
        </button>
      ) : isCurrent ? (
        <button
          type="button"
          disabled
          className="mt-6 w-full rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white"
        >
          Current plan
        </button>
      ) : isFreePlan ? null : (
        <button
          type="button"
          disabled={isSelecting}
          onClick={() => canSelect && onSelect?.(plan.slug)}
          className="mt-6 w-full rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
        >
          {isSelecting ? "Opening payment…" : `Pay via MoMo — ${plan.name}`}
        </button>
      )}
    </div>
  );
}


function InstitutionBillingPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useDashboardAuth();
  const [data, setData] = useState<InstitutionBilling | null>(null);
  const [loading, setLoading] = useState(true);
  const [selecting, setSelecting] = useState<string | null>(null);

  async function loadBilling() {
    try {
      setData(await getInstitutionBilling());
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load billing", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (user.role !== "institution_admin") return;
    void loadBilling();
  }, [user.role]);

  useEffect(() => {
    if (user.role !== "institution_admin") return;
    const payment = searchParams.get("payment");
    if (payment === "cancelled") {
      showToast("Payment cancelled — no charge was made.", "info");
      router.replace("/dashboard/billing");
    }
  }, [user.role, searchParams, router]);

  const [selectedPlanSlug, setSelectedPlanSlug] = useState<string | null>(null);

  function handleSelectPlan(slug: string) {
    setSelectedPlanSlug(slug);
  }

  if (user.role !== "institution_admin") {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center text-sm text-slate-600">
          Billing is managed by your institution administrator.
          <Link href="/dashboard" className="btn btn-outline mt-4 inline-block">
            Back
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="container-page">
        <div className="mx-auto max-w-5xl">
          <CardSkeleton />
        </div>
      </div>
    );
  }

  if (!data) return null;

  const isOnTrial = data.is_free_now && !data.is_on_paid_plan;
  const isCompedPaid = data.is_comped_paid;
  const isActivePaid = data.is_on_paid_plan && !data.is_comped_paid;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-6">
        <Link href="/dashboard" className="text-sm text-slate-500 hover:text-brand-700">
          ← Dashboard
        </Link>

        <PageHeader
          title={`${data.institution?.name || "Institution"} — Plan & Billing`}
          subtitle="Manage your subscription plan. Pay via MoMo when ready to upgrade."
        />

        {/* Plan Status Banner */}
        <div className={`rounded-2xl border px-5 py-4 text-sm ${
          isCompedPaid
            ? "border-brand-200 bg-brand-50 text-brand-950"
            : isActivePaid
            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
            : "border-amber-200 bg-amber-50 text-amber-950"
        }`}>
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${
              isCompedPaid
                ? "bg-brand-600 text-white"
                : isActivePaid
                ? "bg-emerald-600 text-white"
                : "bg-amber-500 text-white"
            }`}>
              {isCompedPaid ? "Granted" : isActivePaid ? "Active" : "Trial"}
            </span>
            <p className="font-semibold">{data.plan.name} Plan</p>
          </div>
          <p className="mt-2 text-sm opacity-90">{data.display_message}</p>
          {data.subscription.expires && data.subscription.days_remaining !== null && (
            <p className="mt-2 text-xs font-semibold">
              ⏳ {data.subscription.days_remaining} days remaining
            </p>
          )}
        </div>

        {/* Usage */}
        <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Your plan</p>
            <p className="mt-1 text-xl font-bold text-slate-900">{data.plan.name}</p>
            <p className="mt-1 text-sm text-slate-600">
              Status: <span className="font-medium text-slate-800">{data.subscription.status}</span>
            </p>
          </div>
          <div className="space-y-3">
            <p className="text-sm font-semibold text-slate-700">Usage this month</p>
            <UsageBar
              used={data.usage.documents_this_month}
              limit={data.plan.document_limit_monthly}
              label="Documents registered"
            />
            <UsageBar used={data.usage.users_total} limit={data.plan.user_limit} label="Team users" />
          </div>
        </div>

        {/* Plan cards */}
        <div>
          <div className="mb-4">
            <h2 className="text-lg font-bold text-slate-900">Available Plans</h2>
            <p className="text-sm text-slate-500">
              All plans billed in RWF. Annual billing gives you 2 months free. Click "Pay via MoMo" to report your payment — your account will be unlocked after admin confirms.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {data.available_plans.map((plan) => (
              <PlanCard
                key={plan.slug}
                plan={plan}
                currentSlug={data.plan.slug}
                onSelect={handleSelectPlan}
                selecting={selecting}
              />
            ))}
          </div>
        </div>

        {/* MoMo Payment Modal */}
        {selectedPlanSlug && (
          <PricingSelectionModal
            isOpen={!!selectedPlanSlug}
            onClose={() => setSelectedPlanSlug(null)}
            defaultTier={selectedPlanSlug}
            onSuccessClaim={() => {
              void loadBilling();
            }}
          />
        )}

        {/* Billing history — only show if there are records */}
        {data.billing_history.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-sm font-semibold text-slate-700 mb-2">Billing history</p>
            <ul className="divide-y divide-slate-100 text-sm">
              {data.billing_history.map((row) => (
                <li key={row.id} className="flex flex-wrap justify-between gap-2 py-3">
                  <span className="text-slate-700">
                    {row.description}
                    {row.payment_provider && (
                      <span className="ml-2 text-xs text-slate-400">
                        · {formatPaymentMethod(row.payment_provider)}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-slate-500">
                    {formatMoney(row.amount_cents, row.currency)} · {row.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}


export default function InstitutionBillingPage() {
  return (
    <Suspense
      fallback={
        <div className="container-page">
          <div className="mx-auto max-w-5xl">
            <CardSkeleton />
          </div>
        </div>
      }
    >
      <InstitutionBillingPageContent />
    </Suspense>
  );
}
