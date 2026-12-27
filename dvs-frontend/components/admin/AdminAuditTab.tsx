"use client";

import PageHeader from "@/components/PageHeader";
import { describeAuditChain, type AuditChainPayload } from "@/lib/audit-chain-ui";
import type { AuditLogRecord } from "@/lib/services/admin";

export type AuditInstitutionOption = { id: string; name: string; code: string };

type AdminAuditTabProps = {
  /** Server-filtered page of entries (filters are applied by the API, not in the browser). */
  institutions: AuditInstitutionOption[];
  actions: string[];
  filterInstitutionId: string;
  filterAction: string;
  filtering: boolean;
  onFilterChange: (next: { institution_id: string; action: string }) => void;
  auditLogs: AuditLogRecord[];
  auditTotal: number;
  auditOffset: number;
  auditLimit: number;
  chainStatus: AuditChainPayload | null;
  verifyingChain: boolean;
  exportingAudit: boolean;
  onVerifyChain: () => void;
  onExportAudit: () => void;
  onPageChange: (offset: number) => void;
};

// Maps action keywords to badge classes defined in globals.css
function auditActionClass(action?: string | null): string {
  if (!action || typeof action !== "string") return "badge-action-admin";
  const a = action.toUpperCase();
  if (a.includes("ISSUED") || a.includes("APPROVED") || a.includes("SIGNED") || a.includes("STAMPED"))
    return "badge-action-issue";
  if (
    a.includes("SUSPENDED") ||
    a.includes("REVOKED") ||
    a.includes("REJECTED") ||
    a.includes("DELETED") ||
    a.includes("TAMPER")
  )
    return "badge-action-danger";
  if (a.includes("FAILED") || a.includes("RESET") || a.includes("BLOCK"))
    return "badge-action-warn";
  if (a.includes("LOGIN") || a.includes("LOGOUT") || a.includes("AUTH"))
    return "badge-action-auth";
  return "badge-action-admin";
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(iso).toLocaleString();
}

export default function AdminAuditTab({
  institutions,
  actions,
  filterInstitutionId,
  filterAction,
  filtering,
  onFilterChange,
  auditLogs,
  auditTotal,
  auditOffset,
  auditLimit,
  chainStatus,
  verifyingChain,
  exportingAudit,
  onVerifyChain,
  onExportAudit,
  onPageChange,
}: AdminAuditTabProps) {
  const filtersActive = Boolean(filterInstitutionId || filterAction);
  const filtered = auditLogs;
  // Keep the selected action selectable even if the actions list has not loaded yet.
  const actionOptions = filterAction && !actions.includes(filterAction) ? [filterAction, ...actions] : actions;

  const chainView = chainStatus ? describeAuditChain(chainStatus) : null;
  const tone = chainView?.tone;
  const currentPage = Math.floor(auditOffset / auditLimit) + 1;
  const totalPages = Math.max(1, Math.ceil(auditTotal / auditLimit));

  return (
    <div className="space-y-4">
      {/* Header + actions row */}
      <div className="card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <PageHeader as="h2"
            title="Audit Logs"
            subtitle={`${auditTotal.toLocaleString()} ${filtersActive ? "matching" : "total"} entries — every administrative and document action recorded by DDVS.`}
          />
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary text-sm"
              onClick={onVerifyChain}
              disabled={verifyingChain}
              aria-label="Run cryptographic audit chain verification"
            >
              {verifyingChain ? (
                <span className="flex items-center gap-1.5">
                  <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                  </svg>
                  Verifying…
                </span>
              ) : (
                <>
                  <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                    <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM2 9a7 7 0 1 1 12.452 4.391l3.328 3.329a.75.75 0 1 1-1.06 1.06l-3.329-3.328A7 7 0 0 1 2 9z" clipRule="evenodd" />
                  </svg>
                  Verify Chain
                </>
              )}
            </button>
            <button
              type="button"
              className="btn btn-outline text-sm"
              onClick={onExportAudit}
              disabled={exportingAudit}
            >
              {exportingAudit ? (
                "Exporting…"
              ) : (
                <>
                  <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                    <path d="M10.75 2.75a.75.75 0 0 0-1.5 0v8.614L6.295 8.235a.75.75 0 1 0-1.09 1.03l4.25 4.5a.75.75 0 0 0 1.09 0l4.25-4.5a.75.75 0 0 0-1.09-1.03l-2.955 3.129V2.75z" />
                    <path d="M3.5 12.75a.75.75 0 0 0-1.5 0v2.5A2.75 2.75 0 0 0 4.75 18h10.5A2.75 2.75 0 0 0 18 15.25v-2.5a.75.75 0 0 0-1.5 0v2.5c0 .69-.56 1.25-1.25 1.25H4.75c-.69 0-1.25-.56-1.25-1.25v-2.5z" />
                  </svg>
                  Export CSV
                </>
              )}
            </button>
          </div>
        </div>

        {/* Chain verification result — shown only after a check */}
        {chainView && (
          <div className={`mt-4 ${tone === "protected" ? "chain-ok" : tone === "legacy" ? "chain-legacy" : "chain-fail"}`}>
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                  tone === "protected"
                    ? "bg-emerald-100 text-emerald-700"
                    : tone === "legacy"
                    ? "bg-amber-100 text-amber-800"
                    : "bg-red-100 text-red-700"
                }`}
                aria-hidden
              >
                {tone === "broken" ? (
                  <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 5zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2z" clipRule="evenodd" />
                  </svg>
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143z" clipRule="evenodd" />
                  </svg>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className={`text-sm font-bold ${
                    tone === "protected" ? "text-emerald-900" : tone === "legacy" ? "text-amber-950" : "text-red-900"
                  }`}>
                    {chainView.title}
                  </p>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${
                    tone === "protected"
                      ? "bg-emerald-200 text-emerald-800"
                      : tone === "legacy"
                      ? "bg-amber-200 text-amber-900"
                      : "bg-red-200 text-red-800"
                  }`}>
                    {chainView.badge}
                  </span>
                </div>
                <p className={`mt-1 text-sm ${
                  tone === "protected" ? "text-emerald-800" : tone === "legacy" ? "text-amber-900" : "text-red-800"
                }`}>
                  {chainView.detail}
                </p>
                <p className={`mt-1 font-mono text-xs ${
                  tone === "protected" ? "text-emerald-700" : tone === "legacy" ? "text-amber-800" : "text-red-700"
                }`}>
                  {chainView.countLine}
                </p>
                <p className="mt-2 text-xs text-slate-600">{chainView.tailNote}</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Logs table */}
      <div className="card">
        {/* Filter row */}
        {(actionOptions.length > 0 || institutions.length > 0 || filtersActive) && (
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <label htmlFor="audit-filter-institution" className="text-xs font-medium text-slate-500 shrink-0">
              Institution
            </label>
            <select
              id="audit-filter-institution"
              className="input max-w-xs py-1.5 text-xs"
              value={filterInstitutionId}
              disabled={filtering}
              onChange={(e) => onFilterChange({ institution_id: e.target.value, action: filterAction })}
            >
              <option value="">All institutions</option>
              {institutions.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.code})
                </option>
              ))}
            </select>
            <label htmlFor="audit-filter-action" className="text-xs font-medium text-slate-500 shrink-0">
              Filter by action
            </label>
            <select
              id="audit-filter-action"
              className="input max-w-xs py-1.5 text-xs"
              value={filterAction}
              disabled={filtering}
              onChange={(e) => onFilterChange({ institution_id: filterInstitutionId, action: e.target.value })}
            >
              <option value="">All actions</option>
              {actionOptions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
            {filtersActive && (
              <button
                type="button"
                onClick={() => onFilterChange({ institution_id: "", action: "" })}
                disabled={filtering}
                className="text-xs text-slate-400 underline hover:text-slate-600"
              >
                Clear
              </button>
            )}
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400" aria-hidden>
              <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9z" />
              </svg>
            </div>
            <p className="mt-3 text-sm font-medium text-slate-600">
              {filtersActive ? "No matching audit entries" : "No audit entries yet"}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {filtersActive
                ? "No entries match the selected institution and action. Clear the filters to see everything."
                : "Audit records will appear here as actions are taken on the platform."}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="table-stack min-w-full text-left text-sm">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Action</th>
                    <th>Actor</th>
                    <th>Target</th>
                    <th>Hash fingerprint</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((log) => (
                    <tr key={log.id}>
                      <td data-label="Time"
                        className="whitespace-nowrap text-slate-500"
                        title={new Date(log.created_at).toLocaleString()}
                      >
                        {relativeTime(log.created_at)}
                      </td>
                      <td data-label="Action">
                        <span className={auditActionClass(log?.action)}>{log?.action || "ACTION"}</span>
                      </td>
                      <td data-label="Actor" className="text-slate-700">
                        {log.actor_role ? (
                          <span className="text-xs capitalize">{log.actor_role.replace(/_/g, " ")}</span>
                        ) : (
                          <span className="text-slate-400 text-xs">system</span>
                        )}
                      </td>
                      <td data-label="Target">
                        <div className="text-slate-700">{log.target_type}</div>
                        {log.target_id && (
                          <div className="mt-0.5 max-w-[180px] break-all font-mono text-[11px] text-slate-400" title={log.target_id}>
                            {log.target_id}
                          </div>
                        )}
                      </td>
                      <td data-label="Fingerprint">
                        {log.chain_hash ? (
                          <code
                            className="font-mono text-[11px] text-slate-400 select-all"
                            title={log.chain_hash}
                          >
                            {log.chain_hash.slice(0, 8)}…{log.chain_hash.slice(-6)}
                          </code>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-sm text-slate-500">
              <span>
                Page {currentPage} of {totalPages} ·{" "}
                <span className="font-medium text-slate-700">{auditTotal.toLocaleString()} {filtersActive ? "matching" : "total"} entries</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  className="btn btn-outline text-xs py-1.5 px-3"
                  disabled={auditOffset === 0}
                  onClick={() => onPageChange(Math.max(0, auditOffset - auditLimit))}
                  aria-label="Previous page"
                >
                  ← Prev
                </button>
                <span className="text-xs tabular-nums">
                  {currentPage}/{totalPages}
                </span>
                <button
                  className="btn btn-outline text-xs py-1.5 px-3"
                  disabled={auditOffset + auditLimit >= auditTotal}
                  onClick={() => onPageChange(auditOffset + auditLimit)}
                  aria-label="Next page"
                >
                  Next →
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
