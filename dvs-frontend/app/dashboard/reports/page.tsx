"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { useDebounce } from "use-debounce";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import { DOCUMENT_TYPE_LABELS } from "@/components/verify/EvidenceSections";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { outcomeLabel } from "@/lib/outcomes";
import { downloadReportCsv } from "@/lib/report-csv";
import { getEffectiveRole } from "@/lib/services/auth";
import { downloadServerFile, getReportSummary, type ReportSummary } from "@/lib/services/reports";
import ScheduledReports from "@/components/dashboard/ScheduledReports";
import { showToast } from "@/lib/toast";
import { AuditTable, ChecksTable, IssuanceTable } from "./ReportTables";

const WARNING_KEYS = ["TAMPERED", "REVOKED", "KEY_REVOKED", "ISSUER_SUSPENDED"] as const;

type Tab = "summary" | "issuance" | "checks" | "audit";

function isoDay(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return isoDay(date);
}

function startOfYear(): string {
  return isoDay(new Date(new Date().getFullYear(), 0, 1));
}

/** A list of labelled bars. The number and the share are always printed, so colour and length are only a help. */
function BarList({ title, rows, empty }: { title: string; rows: Array<{ label: string; count: number }>; empty: string }) {
  const largest = Math.max(1, ...rows.map((row) => row.count));
  const total = rows.reduce((sum, row) => sum + row.count, 0) || 1;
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
                <span className="font-semibold tabular-nums text-slate-900">
                  {row.count.toLocaleString()} <span className="font-normal text-slate-500">· {Math.round((row.count / total) * 100)}%</span>
                </span>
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
  const { user } = useDashboardAuth();
  const role = getEffectiveRole(user);
  const isAdmin = role === "institution_admin";
  const [tab, setTab] = useState<Tab>("summary");
  const [dateFrom, setDateFrom] = useState(daysAgo(29));
  const [dateTo, setDateTo] = useState(daysAgo(0));
  const [applied] = useDebounce({ dateFrom, dateTo }, 300);
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const latestRequest = useRef(0);
  const rangeProblem = dateFrom && dateTo && dateTo < dateFrom ? "The end date is before the start date." : null;
  const period = { from: applied.dateFrom, to: applied.dateTo };
  const periodOk = Boolean(period.from && period.to && period.to >= period.from);

  useEffect(() => {
    if (!periodOk) return;
    const requestId = ++latestRequest.current;
    setLoading(true);
    getReportSummary(period.from, period.to)
      .then((data) => {
        if (requestId === latestRequest.current) setReport(data);
      })
      .catch((err) => {
        if (requestId === latestRequest.current) showToast(err instanceof Error ? err.message : "Could not load the report.", "error");
      })
      .finally(() => {
        if (requestId === latestRequest.current) setLoading(false);
      });
  }, [period.from, period.to, periodOk]);

  const warningTotal = useMemo(
    () => (report ? WARNING_KEYS.reduce((sum, key) => sum + (report.verifications.warnings[key] ?? 0), 0) : 0),
    [report],
  );
  const validChecks = report ? (report.verifications.by_outcome.VERIFIED ?? 0) + (report.verifications.by_outcome.VALID ?? 0) : 0;
  const validShare = report && report.verifications.total > 0 ? Math.round((validChecks / report.verifications.total) * 100) : null;
  const revoked = report?.issued.by_status.revoked ?? 0;

  const typeRows = report
    ? Object.entries(report.issued.by_type).map(([type, count]) => ({ label: DOCUMENT_TYPE_LABELS[type.toUpperCase()] ?? type, count }))
    : [];
  const departmentRows = report
    ? Object.entries(report.issued.by_department ?? {}).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count)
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
    ["Last 7 days", daysAgo(6)],
    ["Last 30 days", daysAgo(29)],
    ["Last 90 days", daysAgo(89)],
    ["This year", startOfYear()],
  ] as const;

  const tabs: { id: Tab; label: string; hint: string }[] = [
    { id: "summary", label: "Summary", hint: "Totals and breakdowns for leadership" },
    { id: "issuance", label: "Issuance", hint: "Every document registered in the period" },
    { id: "checks", label: "Verification", hint: "Who checked your documents, and the result" },
    ...(role === "institution_admin" || role === "auditor" || role === "registrar"
      ? [{ id: "audit" as const, label: "Audit", hint: "Recorded actions, for auditors" }]
      : []),
  ];

  async function exportCurrent(format: "xlsx" | "csv" | "pdf") {
    if (!periodOk || exporting) return;
    setExporting(true);
    try {
      const query = `date_from=${period.from}&date_to=${period.to}&format=${format}`;
      const name = (kind: string) => `ddvs-${kind}-${period.from}-to-${period.to}.${format}`;
      if (tab === "summary") {
        if (format === "csv" && report) downloadReportCsv(report);
        else await downloadServerFile(`/documents/reports/summary/export?${query}`, name("report"));
      } else if (tab === "issuance") {
        await downloadServerFile(`/documents/export?${query}`, name("issuance"));
      } else if (tab === "checks") {
        await downloadServerFile(`/documents/verifications/export?${query}`, name("verification"));
      } else if (isAdmin) {
        await downloadServerFile(`/documents/audit-logs/export?${query}`, name("audit"));
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : "The download failed.", "error");
    } finally {
      setExporting(false);
    }
  }

  const canExport = tab !== "audit" || isAdmin;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="card">
          <PageHeader
            title="Reports"
            subtitle="How many documents your institution issued and how often they were checked, for any period."
            action={
              <div className="flex flex-wrap gap-2 print:hidden">
                {canExport && (
                  <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Download this report">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                      <Download className="h-4 w-4" aria-hidden="true" />
                      {exporting ? "Preparing…" : "Download"}
                    </span>
                    {(tab === "summary" ? (["xlsx", "csv", "pdf"] as const) : (["xlsx", "csv"] as const)).map((format) => (
                      <button
                        key={format}
                        type="button"
                        className="btn btn-outline px-3 py-2 text-xs"
                        disabled={exporting || !periodOk || (tab === "summary" && !report)}
                        onClick={() => void exportCurrent(format)}
                      >
                        {format === "xlsx" ? "Excel" : format === "csv" ? "CSV" : "PDF"}
                      </button>
                    ))}
                  </div>
                )}
                <button type="button" className="btn btn-outline gap-2 text-sm" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  Print or save as PDF
                </button>
              </div>
            }
          />
          <div className="mt-4 flex flex-wrap items-end gap-3 print:hidden">
            <label className="text-xs font-medium text-slate-500">
              From
              <input type="date" className="input mt-1" value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} />
            </label>
            <label className="text-xs font-medium text-slate-500">
              To
              <input type="date" className="input mt-1" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
              {presets.map(([label, from]) => (
                <button
                  key={label}
                  type="button"
                  className="btn btn-outline text-xs"
                  onClick={() => {
                    setDateFrom(from);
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
          <p className="mt-3 hidden text-sm text-slate-700 print:block">Period: {period.from} to {period.to}</p>
        </div>

        <div role="tablist" aria-label="Report type" className="grid grid-cols-2 gap-2 sm:grid-cols-4 print:hidden">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`report-tab-${item.id}`}
              aria-selected={tab === item.id}
              aria-controls="report-panel"
              onClick={() => setTab(item.id)}
              className={`rounded-lg border p-3 text-left transition ${tab === item.id ? "border-brand-600 bg-brand-50 ring-2 ring-brand-600/20" : "border-slate-200 bg-white hover:border-brand-400"}`}
            >
              <p className="text-sm font-bold text-slate-900">{item.label}</p>
              <p className="mt-0.5 text-xs text-slate-500">{item.hint}</p>
            </button>
          ))}
        </div>

        {loading && !report && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        )}

        {report && (
          <div className={`space-y-6 transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
            <p className="text-sm text-slate-500 print:hidden">
              Showing {report.period.from} to {report.period.to}.
            </p>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="card">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Documents issued</p>
                <p className="mt-2 text-3xl font-bold text-brand-900">{report.issued.total.toLocaleString()}</p>
                {(report.issued.waiting_approval ?? 0) > 0 && (
                  <p className="mt-1 text-xs text-slate-500">
                    + {report.issued.waiting_approval} waiting for approval, <Link href="/dashboard/documents/pending" className="underline">not counted yet</Link>
                  </p>
                )}
              </div>
              <div className="card">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Times checked</p>
                <p className="mt-2 text-3xl font-bold text-brand-900">{report.verifications.total.toLocaleString()}</p>
                {validShare !== null && <p className="mt-1 text-xs text-slate-500">{validShare}% came back valid</p>}
              </div>
              <div className={`card ${warningTotal > 0 ? "border-red-200 bg-red-50" : ""}`}>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Checks that raised a warning</p>
                <p className={`mt-2 text-3xl font-bold ${warningTotal > 0 ? "text-red-700" : "text-brand-900"}`}>
                  {warningTotal.toLocaleString()}
                </p>
                {warningTotal > 0 && (
                  <Link href="/dashboard/verifications" className="tap mt-1 inline-block text-sm font-medium text-red-800 underline">
                    See which ones
                  </Link>
                )}
              </div>
              <div className="card">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Revoked in this period</p>
                <p className={`mt-2 text-3xl font-bold ${revoked > 0 ? "text-red-700" : "text-brand-900"}`}>{revoked.toLocaleString()}</p>
              </div>
            </div>

            <div id="report-panel" role="tabpanel" aria-labelledby={`report-tab-${tab}`} className="space-y-6">
              {tab === "summary" &&
                (report.issued.total === 0 && report.verifications.total === 0 ? (
                  <EmptyState title="Nothing in this period" message="No documents were issued and none were checked. Try a longer period." />
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <BarList title="Issued, by type" rows={typeRows} empty="No documents were issued in this period." />
                      <BarList title="Issued, by department" rows={departmentRows} empty="No documents were issued in this period." />
                      <BarList title="Documents, by status" rows={statusRows} empty="No documents were issued in this period." />
                      <BarList title="Checks, by result" rows={outcomeRows} empty="Nobody checked your documents in this period." />
                    </div>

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
                ))}

              {tab === "summary" && isAdmin && <ScheduledReports />}

              {tab === "issuance" && periodOk && (
                <div className="card">
                  <h2 className="mb-3 text-base font-semibold text-slate-900">Documents registered in this period</h2>
                  <IssuanceTable period={period} />
                  <p className="mt-3 text-xs text-slate-500 print:hidden">The spreadsheet contains every document in the period, not only this page.</p>
                </div>
              )}
              {tab === "checks" && periodOk && (
                <div className="card">
                  <h2 className="mb-3 text-base font-semibold text-slate-900">Checks of your documents in this period</h2>
                  <ChecksTable period={period} />
                  <p className="mt-3 text-xs text-slate-500 print:hidden">The spreadsheet contains every check in the period.</p>
                </div>
              )}
              {tab === "audit" && periodOk && (
                <div className="card">
                  <h2 className="mb-3 text-base font-semibold text-slate-900">Recorded actions in this period</h2>
                  <AuditTable period={period} />
                  <p className="mt-3 text-xs text-slate-500 print:hidden">
                    {isAdmin ? "The spreadsheet contains every recorded action in the period." : "Only an institution administrator can download this report."}{" "}
                    <Link href="/dashboard/audit-logs" className="underline">Open the complete audit trail</Link>
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
