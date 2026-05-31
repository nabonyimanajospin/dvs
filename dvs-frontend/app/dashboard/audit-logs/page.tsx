"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import EmptyState from "@/components/EmptyState";
import { getAccessToken } from "@/lib/auth";
import { resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import {
  listInstitutionAuditLogs,
  getInstitutionAuditLogExportUrl,
  type InstitutionAuditLogRecord,
} from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

const LIMIT = 50;

export default function AuditLogsPage() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [logs, setLogs] = useState<InstitutionAuditLogRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);

  async function loadLogs(newOffset = 0) {
    setLoading(true);
    try {
      const page = await listInstitutionAuditLogs(LIMIT, newOffset);
      setLogs(page.items);
      setTotal(page.total);
      setOffset(newOffset);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load audit logs", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    async function init() {
      if (!getAccessToken()) return;
      const user = await resolveCurrentUser();
      if (!user) return;
      setCurrentUser(user);
      setAuthReady(true);
      await loadLogs(0);
    }
    void init();
  }, []);

  async function handleExport() {
    try {
      const token = getAccessToken();
      const res = await fetch(getInstitutionAuditLogExportUrl(), {
        headers: { Authorization: `Bearer ${token}` },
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

  if (!authReady) return (
    <div className="container-page">
      <p className="text-sm text-slate-400">Loading...</p>
    </div>
  );

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-5xl">
        <PageHeader
          title="Audit Logs"
          subtitle="A record of all actions performed by your institution on DVS."
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/dashboard" className="btn btn-outline">Back to Dashboard</Link>
          {currentUser?.role === "institution_admin" && (
            <button type="button" className="btn btn-outline" onClick={handleExport}>
              Export CSV
            </button>
          )}
        </div>

        {loading && (
          <div className="mt-6">
            <TableSkeleton rows={6} />
          </div>
        )}

        {!loading && logs.length === 0 && (
          <EmptyState
            icon="📋"
            title="No audit log entries yet"
            message="Actions performed by your institution will appear here."
          />
        )}

        {!loading && logs.length > 0 && (
          <>
            <div className="mt-6 overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 pr-4 font-medium">Time</th>
                    <th className="py-3 pr-4 font-medium">Action</th>
                    <th className="py-3 pr-4 font-medium">Actor</th>
                    <th className="py-3 pr-4 font-medium">Target</th>
                    <th className="py-3 pr-4 font-medium">Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} className="border-b border-slate-100 last:border-b-0">
                      <td className="py-3 pr-4 text-slate-600 whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-slate-700">{log.actor_role || "system"}</td>
                      <td className="py-3 pr-4 text-slate-700">
                        <div>{log.target_type}</div>
                        {log.target_id && (
                          <div className="font-mono text-xs text-slate-400">{log.target_id}</div>
                        )}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-400">
                        {log.chain_hash ? `${log.chain_hash.slice(0, 12)}...` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
              <span>{total} total entries</span>
              <div className="flex gap-2">
                <button
                  className="btn btn-outline text-xs"
                  disabled={offset === 0}
                  onClick={() => void loadLogs(Math.max(0, offset - LIMIT))}
                >
                  ← Previous
                </button>
                <button
                  className="btn btn-outline text-xs"
                  disabled={offset + LIMIT >= total}
                  onClick={() => void loadLogs(offset + LIMIT)}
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
