"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RefreshCw, CheckCircle2, Clock, Zap, Building2 } from "lucide-react";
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
  const isHigh = pct >= 80;
  return (
    <div>
      <div className="flex justify-between text-xs text-slate-600 mb-1.5">
        <span className="font-medium">{label}</span>
        <span className={isHigh ? "font-bold text-amber-700" : "text-slate-500"}>
          {limit ? `${used} / ${limit}` : `${used} (unlimited)`}
        </span>
      </div>
      {limit ? (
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

  const monthlyRwf = plan.price_monthly_rwf ?? 0;
  const annualRwf = plan.price_annual_rwf ?? 0;
  const overage = plan.overage_per_doc_rwf ?? 0;

  return (
    <div
      className={`flex h-full flex-col rounded-2xl border bg-white p-5 shadow-sm transition-shadow hover:shadow-md ${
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
          ✓ Current plan
        </button>
      ) : isFreePlan ? null : (
        <button
          type="button"
          disabled={isSelecting}
          onClick={() => canSelect && onSelect?.(plan.slug)}
          className="mt-6 w-full rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 transition-colors"
        >
          {isSelecting ? "Opening payment…" : `Pay via MoMo — ${plan.name}`}
        </button>
      )}
    </div>
  );
}

function StatusBadge({ isCompedPaid, isActivePaid }: { isCompedPaid: boolean; isActivePaid: boolean }) {
  if (isCompedPaid) return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-600 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
      <Zap className="h-3 w-3" /> Granted
    </span>
  );
  if (isActivePaid) return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
      <CheckCircle2 className="h-3 w-3" /> Active
    </span>
  );
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
      <Clock className="h-3 w-3" /> Trial
    </span>
  );
}

function InstitutionBillingPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useDashboardAuth();
  const [data, setData] = useState<InstitutionBilling | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selecting, setSelecting] = useState<string | null>(null);
  const [selectedPlanSlug, setSelectedPlanSlug] = useState<string | null>(null);
  const prevPlanSlugRef = useRef<string | null>(null);

  const loadBilling = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const fresh = await getInstitutionBilling();
      // Detect plan upgrade while page is open
      if (prevPlanSlugRef.current && prevPlanSlugRef.current !== fresh.plan.slug) {
        showToast(`Plan updated to ${fresh.plan.name}!`, "success");
      }
      prevPlanSlugRef.current = fresh.plan.slug;
      setData(fresh);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load billing", "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (user.role !== "institution_admin") return;
    void loadBilling();
  }, [user.role, loadBilling]);

  // Refresh when tab regains focus — catches superadmin plan changes
  useEffect(() => {
    if (user.role !== "institution_admin") return;
    const onFocus = () => void loadBilling(true);
    const onVisible = () => { if (document.visibilityState === "visible") void loadBilling(true); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user.role, loadBilling]);

  // Poll every 30s for real-time plan grant detection
  useEffect(() => {
    if (user.role !== "institution_admin") return;
    const interval = setInterval(() => void loadBilling(true), 30_000);
    return () => clearInterval(interval);
  }, [user.role, loadBilling]);

  useEffect(() => {
    if (user.role !== "institution_admin") return;
    const payment = searchParams.get("payment");
    if (payment === "cancelled") {
      showToast("Payment cancelled — no charge was made.", "info");
      router.replace("/dashboard/billing");
    }
  }, [user.role, searchParams, router]);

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
        <div className="mx-auto max-w-5xl"><CardSkeleton /></div>
      </div>
    );
  }

  if (!data) return null;

  const isCompedPaid = data.is_comped_paid;
  const isActivePaid = data.is_on_paid_plan && !data.is_comped_paid;
  const isOnTrial = !data.is_on_paid_plan;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/dashboard" className="text-sm text-slate-500 hover:text-brand-700 transition-colors">
            ← Dashboard
          </Link>
          <button
            type="button"
            onClick={() => void loadBilling(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-brand-700 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        <PageHeader
          title={`${data.institution?.name || "Institution"} — Plan & Billing`}
          subtitle="Manage your subscription plan. Pay via MoMo when ready to upgrade."
        />

        {/* Plan Status Card */}
        <div className={`rounded-2xl border p-5 ${
          isCompedPaid
            ? "border-brand-200 bg-gradient-to-br from-brand-50 to-white"
            : isActivePaid
            ? "border-emerald-200 bg-gradient-to-br from-emerald-50 to-white"
            : "border-amber-200 bg-gradient-to-br from-amber-50 to-white"
        }`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className={`rounded-xl p-2.5 ${
                isCompedPaid ? "bg-brand-100 text-brand-700"
                : isActivePaid ? "bg-emerald-100 text-emerald-700"
                : "bg-amber-100 text-amber-700"
              }`}>
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge isCompedPaid={isCompedPaid} isActivePaid={isActivePaid} />
                  <span className="text-base font-bold text-slate-900">{data.plan.name} Plan</span>
                </div>
                <p className="mt-1 text-sm text-slate-600">{data.display_message}</p>
              </div>
            </div>
            {data.subscription.expires && data.subscription.days_remaining !== null && (
              <div className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-center">
                <p className="text-2xl font-black text-amber-700">{data.subscription.days_remaining}</p>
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
              <span className={`font-semibold ${
                data.subscription.status === "active" ? "text-emerald-700" : "text-amber-700"
              }`}>
                {data.subscription.status}
              </span>
            </p>
            {data.subscription.is_comped && data.subscription.comp_reason && (
              <p className="text-xs text-slate-400 italic">{data.subscription.comp_reason}</p>
            )}
          </div>
          <div className="space-y-4">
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
              All plans billed in RWF. Annual billing gives you 2 months free. Click &quot;Pay via MoMo&quot; to report your payment — your account will be unlocked after admin confirms.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {data.available_plans.map((plan) => (
              <PlanCard
                key={plan.slug}
                plan={plan}
                currentSlug={data.plan.slug}
                onSelect={(slug) => setSelectedPlanSlug(slug)}
                selecting={selecting}
              />
            ))}
          </div>
        </div>

        {selectedPlanSlug && (
          <PricingSelectionModal
            isOpen={!!selectedPlanSlug}
            onClose={() => setSelectedPlanSlug(null)}
            defaultTier={selectedPlanSlug}
            onSuccessClaim={() => void loadBilling(true)}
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
          <div className="mx-auto max-w-5xl"><CardSkeleton /></div>
        </div>
      }
    >
      <InstitutionBillingPageContent />
    </Suspense>
  );
}
