"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import {
  confirmBillingPayment,
  formatMoney,
  formatPaymentMethod,
  formatPriceLine,
  getInstitutionBilling,
  subscribeInstitutionPlan,
  type BillingPlan,
  type InstitutionBilling,
} from "@/lib/services/billing";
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
  freeNow,
  cardReady,
  manualReady,
  onSelect,
  selecting,
}: {
  plan: BillingPlan;
  currentSlug: string;
  freeNow: boolean;
  cardReady: boolean;
  manualReady: boolean;
  onSelect?: (slug: string) => void;
  selecting?: string | null;
}) {
  const isCurrent = plan.slug === currentSlug;
  const listPrice = plan.list_price_monthly_cents ?? plan.price_monthly_cents;
  const canSelect = !isCurrent && plan.slug !== "enterprise" && plan.slug !== "free" && onSelect;
  const isSelecting = selecting === plan.slug;
  const payWithCard = cardReady && !freeNow && listPrice > 0;
  const payManual = manualReady && !cardReady && !freeNow && listPrice > 0;

  return (
    <div
      className={`flex h-full flex-col rounded-2xl border bg-white p-5 shadow-sm ${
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
        <p className="text-3xl font-extrabold tracking-tight text-slate-900">
          {freeNow ? "$0" : formatMoney(plan.effective_price_monthly_cents, plan.currency)}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {freeNow ? (
            <>
              Free now
              {listPrice > 0 && (
                <>
                  {" "}
                  · list {formatPriceLine(listPrice, plan.currency, plan.billing_interval || "month")} later
                </>
              )}
            </>
          ) : (
            formatPriceLine(plan.effective_price_monthly_cents, plan.currency, plan.billing_interval || "month")
          )}
        </p>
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

      <button
        type="button"
        disabled={isCurrent || (!canSelect && plan.slug !== "enterprise") || isSelecting}
        onClick={() => canSelect && onSelect?.(plan.slug)}
        className={`mt-6 w-full rounded-xl px-4 py-2.5 text-sm font-semibold ${
          isCurrent
            ? "bg-brand-700 text-white"
            : canSelect
              ? "border border-brand-300 bg-brand-50 text-brand-800 hover:bg-brand-100"
              : "border border-slate-200 bg-slate-50 text-slate-500"
        }`}
      >
        {isCurrent
          ? "Current plan"
          : isSelecting
            ? payWithCard
              ? "Opening secure checkout…"
              : payManual
                ? "Loading instructions…"
                : "Activating…"
            : plan.slug === "enterprise"
              ? "Contact DDVS admin"
              : canSelect
                ? payWithCard
                  ? `Pay ${formatMoney(listPrice, plan.currency)} — card`
                  : payManual
                    ? `Pay ${formatMoney(listPrice, plan.currency)} — offline`
                    : freeNow
                      ? `Activate ${plan.name} (preview — $0 now)`
                      : plan.cta_label
                : freeNow
                  ? "Available when billing opens"
                  : plan.cta_label}
      </button>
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
    const sessionId = searchParams.get("session_id");
    if (payment === "success" && sessionId) {
      void (async () => {
        try {
          const billing = await confirmBillingPayment(sessionId);
          setData(billing);
          showToast(`Payment received — your plan is now ${billing.plan.name}.`, "success");
        } catch (err) {
          showToast(err instanceof Error ? err.message : "Confirming payment… refresh if plan unchanged.", "info");
          await loadBilling();
        } finally {
          router.replace("/dashboard/billing");
        }
      })();
    } else if (payment === "cancelled") {
      showToast("Payment cancelled — no charge was made.", "info");
      router.replace("/dashboard/billing");
    }
  }, [user.role, searchParams, router]);

  async function handleSelectPlan(slug: string) {
    setSelecting(slug);
    try {
      const result = await subscribeInstitutionPlan(slug);
      if (result.mode === "card" && result.checkout_url) {
        window.location.href = result.checkout_url;
        return;
      }
      if (result.mode === "manual") {
        showToast(
          result.message ||
            result.manual_payment_instructions ||
            "Contact DDVS to complete payment. Your plan activates after payment is confirmed.",
          "info",
        );
        return;
      }
      if (result.billing) {
        setData(result.billing);
        showToast(`Your plan is now ${result.billing.plan.name}. Limits apply immediately.`, "success");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not change plan", "error");
    } finally {
      setSelecting(null);
    }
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

  const freeNow = data.is_free_now ?? data.effective_price_monthly_cents === 0;
  const cardReady = data.card_payments_ready ?? false;
  const manualReady = data.manual_payments_ready ?? false;
  const billingLive = data.billing_enabled && !freeNow;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-6xl space-y-6">
        <Link href="/dashboard" className="text-sm text-slate-500 hover:text-brand-700">
          ← Dashboard
        </Link>

        <PageHeader
          title="Plan & Billing"
          subtitle={
            cardReady
              ? "Pay securely by debit or credit card. Cash, bank transfer, and mobile money are also accepted."
              : manualReady
                ? "Billing is active. Pay by card (when enabled), cash, bank transfer, or mobile money."
                : "Choose how your institution will scale. Early access is free until card billing is switched on."
          }
        />

        {cardReady ? (
          <div className="rounded-2xl border border-brand-200 bg-brand-50 px-5 py-4 text-sm text-brand-900">
            <p className="font-semibold">Card payments enabled</p>
            <p className="mt-1 text-brand-800/90">
              Checkout is powered by Stripe — Visa, Mastercard, and other major cards accepted. You are charged in{" "}
              {data.plan.currency || "USD"}.
            </p>
            {manualReady && data.manual_payment_instructions && (
              <p className="mt-2 text-brand-800/80">{data.manual_payment_instructions}</p>
            )}
          </div>
        ) : manualReady ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-950">
            <p className="font-semibold">Offline payments accepted</p>
            <p className="mt-1 text-amber-900/90">
              {data.manual_payment_instructions ||
                "Pay by cash, bank transfer, or mobile money. An administrator will activate your plan after confirming payment."}
            </p>
            {data.accepted_methods.length > 0 && (
              <p className="mt-2 text-xs font-medium text-amber-800">
                Accepted: {data.accepted_methods.map(formatPaymentMethod).join(" · ")}
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900">
            <p className="font-semibold">DDVS is free for institutions right now</p>
            <p className="mt-1 text-emerald-800/90">{data.display_message}</p>
            {data.subscription.comp_reason && (
              <p className="mt-2 text-xs font-medium text-emerald-700">{data.subscription.comp_reason}</p>
            )}
          </div>
        )}

        <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Your plan</p>
            <p className="mt-1 text-xl font-bold text-slate-900">{data.plan.name}</p>
            <p className="mt-1 text-sm text-slate-600">
              Status: <span className="font-medium text-slate-800">{data.subscription.status}</span>
              {" · "}
              {data.subscription.expires
                ? `${data.subscription.days_remaining ?? 0} days remaining`
                : cardReady
                  ? "Renews each billing period"
                  : "No expiry while complimentary"}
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

        <div>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Plans</h2>
              <p className="text-sm text-slate-500">
                {cardReady
                  ? "Select a plan — pay by card or follow offline payment instructions."
                  : billingLive
                    ? "Select a plan — offline payment instructions will be shown."
                    : "Future list prices: $0 · $5 · $10 · $20 · $100 / month. Charged amount today: $0."}
              </p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {data.available_plans.map((plan) => (
              <PlanCard
                key={plan.slug}
                plan={plan}
                currentSlug={data.plan.slug}
                freeNow={freeNow}
                cardReady={cardReady}
                manualReady={manualReady}
                onSelect={handleSelectPlan}
                selecting={selecting}
              />
            ))}
          </div>
        </div>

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
