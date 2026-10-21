"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import { useBilling } from "@/lib/billing-context";
import { getDocumentAllowance, type DocumentAllowance } from "@/lib/services/documents";

function Meter({ used, limit, label }: { used: number; limit: number | null; label: string }) {
  if (limit === null) {
    return (
      <div>
        <div className="mb-1.5 flex justify-between text-sm">
          <span className="font-medium text-slate-700">{label}</span>
          <span className="text-slate-500">{used} · no limit</span>
        </div>
      </div>
    );
  }
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  const tone = percent >= 100 ? "bg-red-500" : percent >= 80 ? "bg-amber-500" : "bg-brand-500";
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-sm">
        <span className="font-medium text-slate-700">{label}</span>
        <span className={percent >= 80 ? "font-bold text-amber-700" : "text-slate-500"}>{used} of {limit} ({percent}%)</span>
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit} aria-label={label}>
        <div className={`h-full rounded-full transition-all ${tone}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function formatDate(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

export default function UsagePage() {
  const { billing, loading: billingLoading } = useBilling();
  const [allowance, setAllowance] = useState<DocumentAllowance | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      getDocumentAllowance()
        .then((value) => { if (!cancelled) { setAllowance(value); setProblem(null); } })
        .catch((error) => { if (!cancelled) setProblem(error instanceof Error ? error.message : "Could not load your usage."); });
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  if (!allowance && !problem) {
    return (
      <div className="container-page"><div className="mx-auto max-w-3xl" role="status" aria-label="Loading usage"><CardSkeleton /></div></div>
    );
  }

  const ends = formatDate(allowance?.period_ends);
  const limited = allowance?.limit !== null && allowance?.limit !== undefined;
  const planName = allowance?.plan_name ?? billing?.plan.name ?? "Your plan";
  const nearEnd = typeof allowance?.days_left === "number" && allowance.days_left <= 5;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader title="Usage" subtitle="How many documents you have used and how many you can still issue." />

        {problem && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{problem}</p>}

        {allowance && (
          <section className="card space-y-5" aria-label="Documents">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-brand-700">{allowance.kind === "trial" ? "Free trial" : "Current plan"}</p>
                <h2 className="mt-1 text-xl font-bold text-slate-900">{planName}</h2>
                {ends && (
                  <p className={`mt-1 text-sm ${nearEnd ? "font-semibold text-amber-700" : "text-slate-600"}`}>
                    {allowance.kind === "trial" ? "Trial ends" : "Current period ends"} {ends}
                    {typeof allowance.days_left === "number" ? ` · ${allowance.days_left} day${allowance.days_left === 1 ? "" : "s"} left` : ""}
                  </p>
                )}
              </div>
              <Link href="/dashboard/billing" className="btn btn-primary text-sm">Change plan or pay</Link>
            </div>

            {limited ? (
              <>
                <Meter used={allowance.used} limit={allowance.limit} label="Documents issued" />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">Left to issue</p>
                    <p className={`text-3xl font-bold ${(allowance.remaining ?? 0) === 0 ? "text-red-600" : "text-slate-900"}`}>{allowance.remaining}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">Used</p>
                    <p className="text-3xl font-bold text-slate-900">{allowance.used}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">Total allowed</p>
                    <p className="text-3xl font-bold text-slate-900">{allowance.limit}</p>
                  </div>
                </div>
              </>
            ) : (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">Nothing limits how many documents you can issue right now.</p>
            )}

            {allowance.kind === "plan" && formatDate(allowance.period_started) && (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                Counting started on <strong className="text-slate-900">{formatDate(allowance.period_started)}</strong>, the day this plan began.
                {(allowance.issued_before_period ?? 0) > 0 && (
                  <> The <strong className="text-slate-900">{allowance.issued_before_period}</strong> document{allowance.issued_before_period === 1 ? "" : "s"} you issued before then belong to your trial or an earlier plan and are not counted here.</>
                )}
                {(allowance.carried ?? 0) > 0 && <> Your limit includes <strong className="text-slate-900">{allowance.carried}</strong> documents carried over from your last period.</>}
              </p>
            )}
            {allowance.blocked && allowance.blocked_reason && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{allowance.blocked_reason}</p>
            )}
            {!allowance.blocked && limited && (allowance.remaining ?? 0) <= Math.ceil((allowance.limit ?? 0) * 0.2) && (
              <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                You are close to your limit. A batch bigger than {allowance.remaining} documents can be previewed but not generated until you upgrade.
              </p>
            )}
          </section>
        )}

        {billing && (
          <section className="card space-y-4" aria-label="Team and totals">
            <Meter used={billing.usage.users_total} limit={billing.plan.user_limit} label="Team users" />
            <p className="text-sm text-slate-600">
              Documents issued since you joined: <strong className="text-slate-900">{billing.usage.documents_total}</strong>
            </p>
          </section>
        )}
        {billingLoading && !billing && <CardSkeleton />}

        <section className="card text-sm text-slate-600" aria-label="How usage is counted">
          <h2 className="mb-2 text-base font-bold text-slate-900">How usage is counted</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>A document counts when it is issued. A registrar&apos;s submission waits for an administrator and counts only when it is approved, so a submission that is rejected never uses up your allowance.</li>
            <li>On a paid plan, counting starts on the day your payment was confirmed. Documents you issued earlier (for example during the free trial) do not use up the new plan.</li>
            <li>The limit is firm: when it is reached, issuing stops until the plan is renewed or upgraded. A batch larger than what is left can be previewed, but not generated.</li>
            <li>Verifying documents you have already issued is always free and is never blocked.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
