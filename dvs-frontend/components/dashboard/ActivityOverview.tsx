"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import ActivityChart from "@/components/charts/ActivityChart";
import OutcomeDonut from "@/components/charts/OutcomeDonut";
import { CardSkeleton } from "@/components/Skeleton";
import { getReportSummary, type ReportSummary } from "@/lib/services/reports";

// Status colours: fixed, never reused for a plain series. Each is also named in words beside the chart.
const GOOD = "#0ca30c";
const CRITICAL = "#d03b3b";
const NEUTRAL = "#898781";

const ATTENTION = ["TAMPERED", "REVOKED", "KEY_REVOKED", "ISSUER_SUSPENDED"];

/** The last 30 days at a glance: what was issued and checked, how the checks came out, and whether anyone presented an altered file. */
export default function ActivityOverview() {
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getReportSummary()
      .then((data) => !cancelled && setReport(data))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) return null; // the numbers above still work; a missing chart must not look like an error
  if (!report) return <CardSkeleton />;

  const outcomes = report.verifications.by_outcome;
  const genuine = outcomes.VERIFIED ?? 0;
  const attention = ATTENTION.reduce((sum, key) => sum + (outcomes[key] ?? 0), 0);
  const other = Math.max(0, report.verifications.total - genuine - attention);
  const altered = report.verifications.warnings.TAMPERED ?? 0;

  return (
    <div className="space-y-4">
      <h2 className="font-sans text-lg font-semibold text-slate-900">The last 30 days</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-5 lg:col-span-2" aria-labelledby="activity-heading">
          <h3 id="activity-heading" className="text-sm font-semibold text-slate-900">
            Documents issued and times checked, by day
          </h3>
          <div className="mt-3">
            <ActivityChart from={report.period.from} to={report.period.to} issued={report.issued.by_day} checked={report.verifications.by_day} />
          </div>
        </section>

        <div className="min-w-0 space-y-4">
          <section className={`rounded-lg border p-5 ${altered > 0 ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-white"}`} aria-labelledby="tamper-heading">
            <h3 id="tamper-heading" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              {altered > 0 ? <ShieldAlert className="h-4 w-4 text-rose-700" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />}
              Tamper alerts
            </h3>
            <p className={`mt-2 text-3xl font-bold tabular-nums ${altered > 0 ? "text-rose-700" : "text-slate-900"}`}>{altered}</p>
            <p className="mt-1 text-sm text-slate-700">
              {altered > 0
                ? `${altered === 1 ? "Someone" : "People"} presented an altered file in the last 30 days.`
                : "No altered files were presented in the last 30 days."}
            </p>
            {altered > 0 && (
              <Link href="/dashboard/verifications" className="tap mt-1 inline-block text-sm font-semibold text-rose-800 underline">
                See which documents
              </Link>
            )}
          </section>
        </div>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white p-5" aria-labelledby="outcome-heading">
        <h3 id="outcome-heading" className="text-sm font-semibold text-slate-900">
          How the checks came out
        </h3>
        {report.verifications.total === 0 ? (
          <p className="mt-3 text-sm text-slate-600">Nobody has checked one of your documents in this period yet.</p>
        ) : (
          <div className="mt-4">
            <OutcomeDonut
              centreLabel="checks"
              slices={[
                { key: "genuine", label: "Genuine", count: genuine, colour: GOOD },
                { key: "attention", label: "Altered, withdrawn or suspended", count: attention, colour: CRITICAL },
                { key: "other", label: "Not found or other", count: other, colour: NEUTRAL },
              ]}
            />
          </div>
        )}
      </section>
    </div>
  );
}
