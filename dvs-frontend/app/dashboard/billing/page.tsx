"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RefreshCw, Building2 } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { useBilling } from "@/lib/billing-context";
import { getBillingState } from "@/lib/billing-state";
import { getEffectiveRole } from "@/lib/services/auth";
import {
  confirmBillingPayment,
  formatMoney,
  formatPaymentMethod,
  type BillingPlan,
} from "@/lib/services/billing";
import { showToast } from "@/lib/toast";
import PricingSelectionModal from "@/components/billing/PricingSelectionModal";

function UsageBar({ used, limit, label }: { used: number; limit: number | null; label: string }) {
  const pct = limit !== null ? (limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100) : 0;
  const isHigh = pct >= 80;
  return (
    <div>
      <div className="flex justify-between text-xs text-slate-600 mb-1.5">
        <span className="font-medium">{label}</span>
        <span className={isHigh ? "font-bold text-amber-700" : "text-slate-500"}>
          {limit !== null ? `${used} / ${limit}` : `${used} (unlimited)`}
        </span>
      </div>
      {limit !== null ? (
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${isHigh ? "bg-amber-500" : "bg-brand-500"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      ) : (
        <div className="h-2 rounded-full bg-emerald-100" />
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
  paymentPending,
}: {
  plan: BillingPlan;
  currentSlug: string;
  onSelect?: (slug: string) => void;
  paymentPending: boolean;
}) {
  const isCurrent = plan.slug === currentSlug;
  const isFreePlan = plan.slug === "free";
  const isEnterprise = plan.slug === "enterprise";
  const canSelect = plan.is_selectable && !isFreePlan && !isEnterprise && !paymentPending && onSelect;
  const included = (plan.features || []).filter((feature) => feature.included);
  const [showAllFeatures, setShowAllFeatures] = useState(false);
  const visibleFeatures = showAllFeatures ? included : included.slice(0, 4);

  const monthlyRwf = plan.price_monthly_rwf ?? 0;
  const annualRwf = plan.price_annual_rwf ?? 0;
  const overage = plan.overage_per_doc_rwf ?? 0;

  return (
    <div
      className={`flex h-full flex-col rounded-2xl border bg-white p-4 shadow-sm transition-shadow hover:shadow-md ${
        isCurrent ? "border-brand-400 ring-2 ring-brand-100" : "border-slate-200"
      }`}
    >
      <div className="min-h-[1.25rem]">
        {plan.badge ? (
          <p className="text-[10px] font-bold uppercase tracking-widest text-brand-600">{plan.badge}</p>
        ) : (
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{plan.name}</p>
        )}
      </div>
      <h3 className="mt-1 text-lg font-bold text-slate-900">{plan.name}</h3>

      <div className="mt-3">
        {isFreePlan ? (
          <>
            <p className="text-3xl font-extrabold tracking-tight text-emerald-600">Trial</p>
            <p className="mt-1 text-xs text-slate-500">Ends after 90 days or 150 documents, whichever comes first</p>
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
                {monthlyRwf > 0 && annualRwf < monthlyRwf * 12 && <span className="text-emerald-600">(save {Math.round((1 - annualRwf / (monthlyRwf * 12)) * 100)}%)</span>}
              </p>
            )}
            {overage > 0 && (
              <p className="mt-1 text-[10px] text-slate-400">{overage} RWF per extra doc</p>
            )}
          </>
        )}
      </div>

      <p className="mt-3 text-sm text-slate-600 leading-relaxed">{plan.description}</p>

      <ul className="mt-3 flex-1 space-y-1.5">
        {visibleFeatures.map((f) => (
          <li key={f.key || f.label} className="flex gap-2 text-sm text-slate-700">
            <CheckIcon />
            <span>{f.label}</span>
          </li>
        ))}
      </ul>
      {included.length > 4 && (
        <button
          type="button"
          onClick={() => setShowAllFeatures((open) => !open)}
          className="mt-2 text-left text-sm font-semibold text-brand-700 hover:text-brand-800"
        >
          {showAllFeatures ? "Show fewer features" : "See all features"}
        </button>
      )}

      {isEnterprise ? (
        <p className="mt-4 text-sm text-slate-500">Contact support to discuss this plan.</p>
      ) : isFreePlan ? (
        isCurrent && <p className="mt-4 text-center text-sm font-semibold text-brand-700">Current trial</p>
      ) : (
        <button
          type="button"
          disabled={!canSelect}
          onClick={() => canSelect && onSelect?.(plan.slug)}
          className="mt-4 w-full rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 transition-colors"
        >
          {paymentPending ? "Payment under review" : isCurrent ? "Renew this plan" : `Choose ${plan.name}`}
        </button>
      )}
    </div>
  );
}


function InstitutionBillingPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useDashboardAuth();
  const { billing: data, loading, error, refreshBilling } = useBilling();
  const [refreshing, setRefreshing] = useState(false);
  const handledReturn = useRef<string | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [selectedPlanSlug, setSelectedPlanSlug] = useState<string | null>(null);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshBilling();
    } finally {
      setRefreshing(false);
    }
  };

  const payment = searchParams.get("payment");
  const sessionId = searchParams.get("session_id");
  useEffect(() => {
    if (!payment || getEffectiveRole(user) !== "institution_admin") return;
    const key = `${payment}:${sessionId || ""}`;
    if (handledReturn.current === key) return;
    handledReturn.current = key;
    if (payment === "cancelled") {
      showToast("Checkout cancelled. No new plan was activated.", "info");
      router.replace("/dashboard/billing");
      return;
    }
    if (payment === "success") {
      if (!sessionId) {
        setConfirmationError("Missing payment reference. Refresh billing or contact DDVS support to verify the payment.");
        return;
      }
      void confirmBillingPayment(sessionId)
        .then(async () => {
          await refreshBilling();
          showToast("Payment status refreshed.", "success");
          router.replace("/dashboard/billing");
        })
        .catch((err: unknown) => setConfirmationError(err instanceof Error ? err.message : "Unable to confirm payment. Refresh billing to check its status."));
    }
  }, [payment, sessionId, user, refreshBilling, router]);

  if (getEffectiveRole(user) !== "institution_admin") {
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

  if (loading && !data) {
    return (
      <div className="container-page">
        <div className="mx-auto max-w-5xl">
          <CardSkeleton />
        </div>
      </div>
    );
  }

  if (!data) return (
    <div className="container-page"><div className="card mx-auto max-w-xl space-y-3">
      <h1 className="text-lg font-bold text-slate-900">Billing is unavailable</h1>
      <p role="alert" className="text-sm text-slate-600">{error || "Billing information could not be loaded."}</p>
      <button type="button" onClick={() => void handleRefresh()} disabled={refreshing || loading} className="btn btn-primary">{refreshing ? "Retrying..." : "Try again"}</button>
    </div></div>
  );
  const state = getBillingState(data);

  const isCompedPaid = data.is_comped_paid;
  const isActivePaid = state.activePaid && !data.is_comped_paid;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/dashboard" className="text-sm text-slate-500 hover:text-brand-700 transition-colors">
            ← Dashboard
          </Link>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing || loading}
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-brand-700 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        <PageHeader
          title={`${data.institution?.name || "Institution"} — Plan & Billing`}
          subtitle="Review your access, payment notices, usage, and renewal options."
        />

        {(error || confirmationError) && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error || confirmationError}{data && " Your last loaded billing details are shown below."}</div>}
        {state.pending && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><strong>Payment awaiting verification</strong><p className="mt-1">Reference: {data.institution?.payment_claim_reference}. We check for updates automatically. Please wait for review before submitting another payment notice.</p></div>}
        {state.rejection && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"><strong>Payment notice declined</strong><p className="mt-1">{state.rejection}</p><p className="mt-1">Review your transaction details and choose a plan below to submit a corrected notice.</p></div>}

        {/* Plan Status Card */}
        <div
          className={`rounded-2xl border p-5 ${
            isCompedPaid
              ? "border-brand-200 bg-gradient-to-br from-brand-50 to-white"
              : isActivePaid
              ? "border-emerald-200 bg-gradient-to-br from-emerald-50 to-white"
              : "border-amber-200 bg-gradient-to-br from-amber-50 to-white"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                className={`rounded-xl p-2.5 ${
                  isCompedPaid
                    ? "bg-brand-100 text-brand-700"
                    : isActivePaid
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-amber-100 text-amber-700"
                }`}
              >
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${state.expired || state.paused ? "bg-amber-100 text-amber-900" : state.activePaid ? "bg-emerald-100 text-emerald-800" : "bg-brand-100 text-brand-800"}`}>{state.label}</span>
                  <span className="text-base font-bold text-slate-900">{data.plan.name} Plan</span>
                </div>
                <p className="mt-1 text-sm text-slate-600">{data.display_message}</p>
              </div>
            </div>
            {data.subscription.expires && data.subscription.days_remaining !== null && (
              <div className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-center">
                <p className="text-2xl font-black text-amber-700">{Math.max(0, data.subscription.days_remaining)}</p>
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600">days left</p>
              </div>
            )}
          </div>
        </div>

        {/* Usage */}
        <div className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
          <div className="space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Current plan</p>
            <p className="text-xl font-bold text-slate-900">{data.plan.name}</p>
            <p className="text-sm text-slate-500">
              Status:{" "}
              <span
                className={`font-semibold ${
                  data.subscription.status === "active" ? "text-emerald-700" : "text-amber-700"
                }`}
              >
                {state.label}
              </span>
            </p>
            {data.subscription.is_comped && data.subscription.comp_reason && (
              <p className="text-xs text-slate-400 italic">{data.subscription.comp_reason}</p>
            )}
          </div>
          <div className="space-y-4">
            <p className="text-sm font-semibold text-slate-700">{state.isTrial ? "Trial usage" : "Usage this month"}</p>
            <UsageBar
              used={state.isTrial ? state.trialUsed : data.usage.documents_this_month}
              limit={state.isTrial ? state.trialLimit : data.plan.document_limit_monthly}
              label={state.isTrial ? "Documents across the entire trial" : "Documents registered this month"}
            />
            <UsageBar used={data.usage.users_total} limit={data.plan.user_limit} label="Team users" />
          </div>
        </div>

        {/* Plan cards */}
        <div>
          <div className="mb-4">
            <h2 className="text-lg font-bold text-slate-900">Available Plans</h2>
            <p className="text-sm text-slate-500">
              All plans billed in RWF. Annual billing gives you 2 months free. Click &quot;Pay via
              MoMo&quot; to report your payment — your account will be unlocked after admin confirms.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {data.available_plans.map((plan) => (
              <PlanCard
                key={plan.slug}
                plan={plan}
                currentSlug={data.plan.slug}
                onSelect={(slug) => setSelectedPlanSlug(slug)}
                paymentPending={state.pending}
              />
            ))}
          </div>
        </div>

        {selectedPlanSlug && (
          <PricingSelectionModal
            isOpen={!!selectedPlanSlug}
            onClose={() => setSelectedPlanSlug(null)}
            defaultTier={selectedPlanSlug}
            onSuccessClaim={() => {
              setSelectedPlanSlug(null);
            }}
          />
        )}

        {data.billing_history.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-sm font-semibold text-slate-700 mb-3">Billing history</p>
            <ul className="divide-y divide-slate-100 text-sm">
              {data.billing_history.map((row) => (
                <li key={row.id} className="flex flex-wrap justify-between gap-2 py-3">
                  <span className="text-slate-700">
                    {row.description}
                    <span className="mt-1 block text-xs text-slate-500">{new Date(row.created_at).toLocaleString()}{row.provider_reference ? ` ? ${row.provider_reference}` : ""}</span>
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
