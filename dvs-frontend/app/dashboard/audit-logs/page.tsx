"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import EmptyState from "@/components/EmptyState";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import {
  listInstitutionAuditLogs,
  getInstitutionAuditLogExportUrl,
  type InstitutionAuditLogRecord,
} from "@/lib/services/documents";
import { showToast } from "@/lib/toast";
import { useDebounce } from "use-debounce";
import LogFilters from "@/components/dashboard/LogFilters";
import { dateRangeProblem, EMPTY_LOG_FILTERS, hasActiveFilters, type LogFilterValues } from "@/lib/log-filters";

const LIMIT = 50;

export default function AuditLogsPage() {
  useDashboardAuth();
  const [logs, setLogs] = useState<InstitutionAuditLogRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [filters, setFilters] = useState<LogFilterValues>(EMPTY_LOG_FILTERS);
  const [appliedFilters] = useDebounce(filters, 300);
  const latestRequest = useRef(0);
  const filtered = hasActiveFilters(appliedFilters);

  async function loadLogs(newOffset = 0, active: LogFilterValues = appliedFilters) {
    if (dateRangeProblem(active)) return; // the form already explains the problem
    const requestId = ++latestRequest.current;
    setLoading(true);
    try {
      const page = await listInstitutionAuditLogs(LIMIT, newOffset, active);
      if (requestId !== latestRequest.current) return; // a newer search replaced this one
      setLogs(page.items);
      setTotal(page.total);
      setOffset(newOffset);
      setLoadedOnce(true);
    } catch (err) {
      if (requestId !== latestRequest.current) return;
      showToast(err instanceof Error ? err.message : "Failed to load audit logs", "error");
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }

  useEffect(() => {
    void loadLogs(0, appliedFilters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedFilters]);

  async function handleExport() {
    try {
      const res = await fetch(getInstitutionAuditLogExportUrl(), {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "dvs_audit_logs.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Export failed", "error");
    }
  }

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-5xl">
        <PageHeader
          title="Audit Logs"
          subtitle="A record of all actions performed by your institution on DVS."
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/dashboard" className="btn btn-outline">Back to Dashboard</Link>
          <button type="button" className="btn btn-primary" onClick={() => void handleExport()}>
            Export CSV
          </button>
        </div>

        <div className="mt-6">
          <LogFilters
            value={filters}
            onChange={setFilters}
            searchLabel="Search the audit log"
            searchPlaceholder="Search by action or document ID…"
          />
        </div>

        {loading && !loadedOnce ? (
          <div className="mt-6"><TableSkeleton rows={6} /></div>
        ) : logs.length === 0 && !loading ? (
          <EmptyState
            title={filtered ? "No entries match these filters" : "No audit logs yet"}
            message={
              filtered
                ? "Try a wider date range or clear the filters."
                : "Actions such as document registration and user changes will appear here."
            }
          />
        ) : (
          <div className={`transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
            <div className="mt-6 overflow-x-auto">
              <table className="table-stack min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 pr-4 font-medium">Timestamp</th>
                    <th className="py-3 pr-4 font-medium">Action</th>
                    <th className="py-3 pr-4 font-medium">Target</th>
                    <th className="py-3 pr-4 font-medium">Actor</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} className="border-b border-slate-100 last:border-b-0">
                      <td data-label="Time" className="py-3 pr-4 text-slate-600">{new Date(log.created_at).toLocaleString()}</td>
                      <td data-label="Action" className="py-3 pr-4 font-mono text-xs text-slate-800">{log.action}</td>
                      <td data-label="Target" className="py-3 pr-4 text-slate-800">{log.target_id ?? log.target_type}</td>
                      <td data-label="Actor" className="py-3 pr-4 text-slate-600">{log.actor_role}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
              <span>
                Showing {offset + 1}–{Math.min(offset + LIMIT, total)} of {total}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-outline text-xs"
                  disabled={offset === 0}
                  onClick={() => void loadLogs(Math.max(0, offset - LIMIT), appliedFilters)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn btn-outline text-xs"
                  disabled={offset + LIMIT >= total}
                  onClick={() => void loadLogs(offset + LIMIT, appliedFilters)}
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
