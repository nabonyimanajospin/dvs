"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { useDebounce } from "use-debounce";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import { DOCUMENT_TYPE_LABELS } from "@/components/verify/EvidenceSections";
import { outcomeLabel } from "@/lib/outcomes";
import { downloadReportCsv } from "@/lib/report-csv";
import { getReportSummary, type ReportSummary } from "@/lib/services/reports";
import { showToast } from "@/lib/toast";

const WARNING_KEYS = ["TAMPERED", "REVOKED", "KEY_REVOKED", "ISSUER_SUSPENDED"] as const;

function isoDay(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return isoDay(date);
}

/** A list of labelled bars. The number is always printed, so colour and length are only a help. */
function BarList({ title, rows, empty }: { title: string; rows: Array<{ label: string; count: number }>; empty: string }) {
  const largest = Math.max(1, ...rows.map((row) => row.count));
  return (
    <div className="card">
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {rows.map((row) => (
            <li key={row.label}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-700">{row.label}</span>
                <span className="font-semibold tabular-nums text-slate-900">{row.count.toLocaleString()}</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.max(3, (row.count / largest) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ReportsPage() {
  const [dateFrom, setDateFrom] = useState(daysAgo(29));
  const [dateTo, setDateTo] = useState(daysAgo(0));
  const [applied] = useDebounce({ dateFrom, dateTo }, 300);
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const latestRequest = useRef(0);
  const rangeProblem = dateFrom && dateTo && dateTo < dateFrom ? "The end date is before the start date." : null;

  useEffect(() => {
    if (!applied.dateFrom || !applied.dateTo || applied.dateTo < applied.dateFrom) return;
    const requestId = ++latestRequest.current;
    setLoading(true);
    getReportSummary(applied.dateFrom, applied.dateTo)
      .then((data) => {
        if (requestId === latestRequest.current) setReport(data);
      })
      .catch((err) => {
        if (requestId === latestRequest.current) showToast(err instanceof Error ? err.message : "Could not load the report.", "error");
      })
      .finally(() => {
        if (requestId === latestRequest.current) setLoading(false);
      });
  }, [applied]);

  const warningTotal = useMemo(
    () => (report ? WARNING_KEYS.reduce((sum, key) => sum + (report.verifications.warnings[key] ?? 0), 0) : 0),
    [report],
  );

  const typeRows = report
    ? Object.entries(report.issued.by_type).map(([type, count]) => ({ label: DOCUMENT_TYPE_LABELS[type.toUpperCase()] ?? type, count }))
    : [];
  const statusRows = report
    ? Object.entries(report.issued.by_status).map(([status, count]) => ({ label: status.replaceAll("_", " "), count }))
    : [];
  const outcomeRows = report
    ? Object.entries(report.verifications.by_outcome)
        .sort((a, b) => b[1] - a[1])
        .map(([outcome, count]) => ({ label: outcomeLabel(outcome), count }))
    : [];

  const days = useMemo(() => {
    if (!report) return [];
    const merged = new Map<string, { issued: number; checked: number }>();
    for (const { day, count } of report.issued.by_day) merged.set(day, { issued: count, checked: 0 });
    for (const { day, count } of report.verifications.by_day) {
      merged.set(day, { issued: merged.get(day)?.issued ?? 0, checked: count });
    }
    return [...merged.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [report]);

  const presets = [
    ["Last 7 days", 6],
    ["Last 30 days", 29],
    ["Last 90 days", 89],
  ] as const;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="card">
          <PageHeader
            title="Reports"
            subtitle="How many documents your institution issued and how often they were checked."
            action={
              report ? (
                <button type="button" className="btn btn-outline gap-2 text-sm" onClick={() => downloadReportCsv(report)}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download as spreadsheet
                </button>
              ) : undefined
            }
          />
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="text-xs font-medium text-slate-500">
              From
              <input type="date" className="input mt-1" value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} />
            </label>
            <label className="text-xs font-medium text-slate-500">
              To
              <input type="date" className="input mt-1" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
              {presets.map(([label, back]) => (
                <button
                  key={label}
                  type="button"
                  className="btn btn-outline text-xs"
                  onClick={() => {
                    setDateFrom(daysAgo(back));
                    setDateTo(daysAgo(0));
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {rangeProblem && (
            <p role="alert" className="mt-2 text-xs text-red-700">
              {rangeProblem}
            </p>
          )}
        </div>

        {loading && !report && (
          <div className="grid gap-4 sm:grid-cols-3">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        )}

        {report && (
          <div className={`space-y-6 transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
            <p className="text-sm text-slate-500">
              Showing {report.period.from} to {report.period.to}.
            </p>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="card">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Documents issued</p>
                <p className="mt-2 text-3xl font-bold text-brand-900">{report.issued.total.toLocaleString()}</p>
              </div>
              <div className="card">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Times checked</p>
                <p className="mt-2 text-3xl font-bold text-brand-900">{report.verifications.total.toLocaleString()}</p>
              </div>
              <div className={`card ${warningTotal > 0 ? "border-red-200 bg-red-50" : ""}`}>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Checks that raised a warning</p>
                <p className={`mt-2 text-3xl font-bold ${warningTotal > 0 ? "text-red-700" : "text-brand-900"}`}>
                  {warningTotal.toLocaleString()}
                </p>
                {warningTotal > 0 && (
                  <Link href="/dashboard/verifications" className="mt-1 inline-block text-sm font-medium text-red-800 underline">
                    See which ones
                  </Link>
                )}
              </div>
            </div>

            {report.issued.total === 0 && report.verifications.total === 0 ? (
              <EmptyState title="Nothing in this period" message="No documents were issued and none were checked. Try a longer period." />
            ) : (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  <BarList title="Issued, by type" rows={typeRows} empty="No documents were issued in this period." />
                  <BarList title="Issued, by status" rows={statusRows} empty="No documents were issued in this period." />
                </div>
                <BarList title="Checks, by result" rows={outcomeRows} empty="Nobody checked your documents in this period." />

                <div className="card">
                  <h2 className="text-base font-semibold text-slate-900">Day by day</h2>
                  <div className="mt-3 overflow-x-auto">
                    <table className="min-w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-4 font-medium">Day</th>
                          <th className="py-2 pr-4 font-medium">Issued</th>
                          <th className="py-2 pr-4 font-medium">Checked</th>
                        </tr>
                      </thead>
                      <tbody>
                        {days.map(([day, counts]) => (
                          <tr key={day} className="border-b border-slate-100 last:border-b-0">
                            <td className="py-2 pr-4 text-slate-700">{day}</td>
                            <td className="py-2 pr-4 tabular-nums">{counts.issued}</td>
                            <td className="py-2 pr-4 tabular-nums">{counts.checked}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
