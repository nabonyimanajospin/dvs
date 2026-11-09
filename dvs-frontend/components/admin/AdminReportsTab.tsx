"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useDebounce } from "use-debounce";
import ActivityChart from "@/components/charts/ActivityChart";
import BarList from "@/components/charts/BarList";
import OutcomeDonut from "@/components/charts/OutcomeDonut";
import EmptyState from "@/components/EmptyState";
import DownloadMenu, { type DownloadFormat } from "@/components/ui/DownloadMenu";
import { CardSkeleton } from "@/components/Skeleton";
import { DOCUMENT_TYPE_LABELS } from "@/components/verify/EvidenceSections";
import { outcomeLabel } from "@/lib/outcomes";
import { downloadServerFile, getPlatformReportSummary, type PlatformReportSummary } from "@/lib/services/reports";
import { showToast } from "@/lib/toast";

// Status colours: fixed, never reused for a plain series. Each is also named in words beside the chart.
const GOOD = "#0ca30c";
const CRITICAL = "#d03b3b";
const NEUTRAL = "#898781";
const ATTENTION = ["TAMPERED", "REVOKED", "KEY_REVOKED", "ISSUER_SUSPENDED"];

const INSTITUTION_STATUS_LABELS: Record<string, string> = {
  approved: "Approved",
  pending: "Applied, not yet reviewed",
  needs_info: "Asked for more information",
  suspended: "Suspended",
  archived: "Archived",
};

function isoDay(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return isoDay(date);
}

/**
 * The platform report: what every institution issued and how its documents were checked, for any period. It can also
 * show one institution on its own, with the same figures that institution sees on its own reports screen.
 */
export default function AdminReportsTab() {
  const [dateFrom, setDateFrom] = useState(daysAgo(29));
  const [dateTo, setDateTo] = useState(daysAgo(0));
  const [applied] = useDebounce({ dateFrom, dateTo }, 300);
  const [report, setReport] = useState<PlatformReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [search, setSearch] = useState("");
  // "" is every institution; otherwise the code of the one institution shown.
  const [scope, setScope] = useState("");
  // The institutions to choose from, kept from the all-institutions report so the list stays while one is shown.
  const [choices, setChoices] = useState<Array<{ code: string; name: string }>>([]);
  const latestRequest = useRef(0);
  const rangeProblem = dateFrom && dateTo && dateTo < dateFrom ? "The end date is before the start date." : null;
  const periodOk = Boolean(applied.dateFrom && applied.dateTo && applied.dateTo >= applied.dateFrom);

  useEffect(() => {
    if (!periodOk) return;
    const requestId = ++latestRequest.current;
    setLoading(true);
    getPlatformReportSummary(applied.dateFrom, applied.dateTo, scope || undefined)
      .then((data) => {
        if (requestId !== latestRequest.current) return;
        setReport(data);
        if (data.institutions?.activity) {
          setChoices(
            data.institutions.activity
              .map((row) => ({ code: row.code, name: row.name }))
              .sort((a, b) => a.name.localeCompare(b.name)),
          );
        }
      })
      .catch((err) => {
        if (requestId === latestRequest.current) showToast(err instanceof Error ? err.message : "Could not load the report.", "error");
      })
      .finally(() => {
        if (requestId === latestRequest.current) setLoading(false);
      });
  }, [applied.dateFrom, applied.dateTo, periodOk, scope]);

  const activity = useMemo(() => {
    const rows = report?.institutions?.activity ?? [];
    const term = search.trim().toLowerCase();
    return term ? rows.filter((row) => `${row.name} ${row.code}`.toLowerCase().includes(term)) : rows;
  }, [report, search]);

  function openInstitution(code: string) {
    setScope(code);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function download(format: DownloadFormat) {
    if (!periodOk || exporting) return;
    setExporting(true);
    try {
      const params = new URLSearchParams({ date_from: applied.dateFrom, date_to: applied.dateTo, format });
      if (scope) params.set("institution", scope);
      const stem = scope ? `dvs_report_${scope}` : "dvs_platform_report";
      await downloadServerFile(`/admin/reports/summary/export?${params.toString()}`, `${stem}_${applied.dateFrom}_${applied.dateTo}.${format}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "The download failed.", "error");
    } finally {
      setExporting(false);
    }
  }

  const presets = [
    ["Last 7 days", daysAgo(6)],
    ["Last 30 days", daysAgo(29)],
    ["Last 90 days", daysAgo(89)],
    ["This year", isoDay(new Date(new Date().getFullYear(), 0, 1))],
  ] as const;

  const outcomes = report?.verifications.by_outcome ?? {};
  const genuine = outcomes.VERIFIED ?? 0;
  const attention = ATTENTION.reduce((sum, key) => sum + (outcomes[key] ?? 0), 0);
  const other = Math.max(0, (report?.verifications.total ?? 0) - genuine - attention);
  const validShare = report && report.verifications.total > 0 ? Math.round((genuine / report.verifications.total) * 100) : null;
  const approved = report?.institutions?.by_status.approved ?? 0;
  // The report on screen matches the choice (a new choice keeps the old figures, dimmed, until the new ones arrive).
  const single = report?.institution ?? null;
  const scopeName = scope ? (choices.find((item) => item.code === scope)?.name ?? single?.name ?? scope) : null;

  return (
    <div className="space-y-6">
      <div className="card print:border-0 print:p-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">{scopeName ? `Report: ${scopeName}` : "Platform report"}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {scopeName
                ? "This institution only: documents issued and how they were checked, as it sees them itself."
                : "Every institution: documents issued, how they were checked, and who is active."}
            </p>
          </div>
          <DownloadMenu busy={exporting} disabled={!periodOk || !report} onDownload={(format) => void download(format)} onPrint={() => window.print()} />
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3 print:hidden">
          <label className="w-full text-xs font-medium text-slate-500 sm:w-auto">
            Institution
            <select className="input mt-1 block w-full sm:w-auto sm:min-w-[14rem] sm:max-w-xs" aria-label="Institution" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="">All institutions</option>
              {choices.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.name} ({item.code})
                </option>
              ))}
            </select>
          </label>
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
        <p className="mt-3 hidden text-sm text-slate-700 print:block">
          {scopeName ? `${scopeName} · ` : ""}Period: {applied.dateFrom} to {applied.dateTo}
        </p>
        {scope && (
          <button type="button" className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-900 print:hidden" onClick={() => setScope("")}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to all institutions
          </button>
        )}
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
            {single ? (
              <div className="card">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Institution</p>
                <p className="mt-2 truncate text-lg font-bold text-brand-900" title={single.name}>{single.name}</p>
                <p className="mt-1 text-xs text-slate-500">
                  <span className="font-mono">{single.code}</span> · {INSTITUTION_STATUS_LABELS[single.status] ?? single.status}
                </p>
              </div>
            ) : (
              <div className="card">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Approved institutions</p>
                <p className="mt-2 text-3xl font-bold text-brand-900">{approved.toLocaleString()}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {(report.institutions?.new_applications ?? 0).toLocaleString()} new application{report.institutions?.new_applications === 1 ? "" : "s"} in this period
                </p>
              </div>
            )}
            <div className="card">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Documents issued</p>
              <p className="mt-2 text-3xl font-bold text-brand-900">{report.issued.total.toLocaleString()}</p>
              {(report.issued.waiting_approval ?? 0) > 0 && (
                <p className="mt-1 text-xs text-slate-500">+ {report.issued.waiting_approval} waiting for approval</p>
              )}
            </div>
            <div className="card">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Times checked</p>
              <p className="mt-2 text-3xl font-bold text-brand-900">{report.verifications.total.toLocaleString()}</p>
              {validShare !== null && <p className="mt-1 text-xs text-slate-500">{validShare}% came back genuine</p>}
            </div>
            <div className={`card ${attention > 0 ? "border-red-200 bg-red-50" : ""}`}>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Checks that raised a warning</p>
              <p className={`mt-2 text-3xl font-bold ${attention > 0 ? "text-red-700" : "text-brand-900"}`}>{attention.toLocaleString()}</p>
              <p className="mt-1 text-xs text-slate-500">Altered, withdrawn or from a suspended issuer</p>
            </div>
          </div>

          {report.issued.total === 0 && report.verifications.total === 0 ? (
            <EmptyState title="Nothing in this period" message="No documents were issued and none were checked. Try a longer period." />
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-3">
                <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-5 lg:col-span-2" aria-labelledby="platform-activity-heading">
                  <h3 id="platform-activity-heading" className="text-sm font-semibold text-slate-900">
                    Documents issued and times checked, by day
                  </h3>
                  <div className="mt-3">
                    <ActivityChart from={report.period.from} to={report.period.to} issued={report.issued.by_day} checked={report.verifications.by_day} />
                  </div>
                </section>
                <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-5" aria-labelledby="platform-outcome-heading">
                  <h3 id="platform-outcome-heading" className="text-sm font-semibold text-slate-900">
                    How the checks came out
                  </h3>
                  {report.verifications.total === 0 ? (
                    <p className="mt-3 text-sm text-slate-600">No document was checked in this period.</p>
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

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {single ? (
                  <BarList
                    title="Issued, by department"
                    rows={Object.entries(report.issued.by_department ?? {})
                      .sort((a, b) => b[1] - a[1])
                      .map(([department, count]) => ({ label: department || "No department", count }))}
                    empty="No documents were issued in this period."
                  />
                ) : (
                  <BarList
                    title="Institutions, by status"
                    rows={Object.entries(report.institutions?.by_status ?? {})
                      .sort((a, b) => b[1] - a[1])
                      .map(([status, count]) => ({ label: INSTITUTION_STATUS_LABELS[status] ?? status, count }))}
                    empty="No institutions yet."
                  />
                )}
                <BarList
                  title="Issued, by type"
                  rows={Object.entries(report.issued.by_type)
                    .sort((a, b) => b[1] - a[1])
                    .map(([type, count]) => ({ label: DOCUMENT_TYPE_LABELS[type.toUpperCase()] ?? type, count }))}
                  empty="No documents were issued in this period."
                />
                <BarList
                  title="Checks, by result"
                  rows={Object.entries(report.verifications.by_outcome)
                    .sort((a, b) => b[1] - a[1])
                    .map(([outcome, count]) => ({ label: outcomeLabel(outcome), count }))}
                  empty="No document was checked in this period."
                />
              </div>
            </>
          )}

          {!single && (
          <section className="card" aria-labelledby="institution-activity-heading">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h3 id="institution-activity-heading" className="text-base font-semibold text-slate-900">
                Activity by institution
              </h3>
              <label className="text-xs font-medium text-slate-500 print:hidden">
                Find an institution
                <input
                  type="search"
                  className="input mt-1"
                  placeholder="Name or code"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            </div>
            {activity.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">{search ? "No institution matches." : "No issuing institutions yet."}</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-4 font-medium">Institution</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 pr-4 text-right font-medium">Issued</th>
                      <th className="py-2 pr-4 text-right font-medium">Checks</th>
                      <th className="py-2 pr-4 text-right font-medium">Warnings</th>
                      <th className="hidden py-2 md:table-cell print:hidden">
                        <span className="sr-only">Open report</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {activity.map((row) => (
                      <tr key={row.code} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-2 pr-4">
                          <button
                            type="button"
                            className="text-left font-medium text-slate-900 underline-offset-2 hover:text-brand-800 hover:underline print:no-underline"
                            onClick={() => openInstitution(row.code)}
                          >
                            {row.name}
                          </button>{" "}
                          <span className="font-mono text-xs text-slate-500">{row.code}</span>
                        </td>
                        <td className="py-2 pr-4 text-slate-700">{INSTITUTION_STATUS_LABELS[row.status] ?? row.status}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{row.issued.toLocaleString()}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{row.checks.toLocaleString()}</td>
                        <td className={`py-2 pr-4 text-right tabular-nums ${row.warnings > 0 ? "font-semibold text-red-700" : ""}`}>
                          {row.warnings.toLocaleString()}
                        </td>
                        <td className="hidden py-2 text-right md:table-cell print:hidden">
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-brand-700 hover:text-brand-900"
                            onClick={() => openInstitution(row.code)}
                            aria-label={`Open the report for ${row.name}`}
                          >
                            Report
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          )}
        </div>
      )}
    </div>
  );
}
