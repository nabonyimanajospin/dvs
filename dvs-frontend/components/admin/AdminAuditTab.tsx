"use client";

import PageHeader from "@/components/PageHeader";
import type { AuditLogRecord } from "@/lib/services/admin";

type AdminAuditTabProps = {
  auditLogs: AuditLogRecord[];
  auditTotal: number;
  auditOffset: number;
  auditLimit: number;
  chainStatus: { status: string; checked: number; message: string } | null;
  verifyingChain: boolean;
  exportingAudit: boolean;
  onVerifyChain: () => void;
  onExportAudit: () => void;
  onPageChange: (offset: number) => void;
};

export default function AdminAuditTab({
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
  return (
    <div className="card">
      <PageHeader title="Audit Logs" subtitle="All administrative and document actions recorded by DDVS." />
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          className="btn btn-outline text-sm"
          onClick={onVerifyChain}
          disabled={verifyingChain}
        >
          {verifyingChain ? "Verifying..." : "Verify Audit Chain"}
        </button>
        <button
          type="button"
          className="btn btn-outline text-sm"
          onClick={onExportAudit}
          disabled={exportingAudit}
        >
          {exportingAudit ? "Exporting..." : "⬇ Export CSV"}
        </button>
      </div>
      {chainStatus && (
        <div
          className={`mt-3 rounded-xl border p-3 text-sm font-medium ${
            chainStatus.status === "ok"
              ? "border-green-200 bg-green-50 text-green-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {chainStatus.status === "ok" ? "OK —" : "Failed —"} {chainStatus.message} ({chainStatus.checked}{" "}
          entries checked)
        </div>
      )}
      {auditLogs.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">No audit log entries yet.</p>
      ) : (
        <>
          <div className="mt-4 overflow-x-auto">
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
                {auditLogs.map((log) => (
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
            <span>{auditTotal} total entries</span>
            <div className="flex gap-2">
              <button
                className="btn btn-outline text-xs"
                disabled={auditOffset === 0}
                onClick={() => onPageChange(Math.max(0, auditOffset - auditLimit))}
              >
                ← Previous
              </button>
              <button
                className="btn btn-outline text-xs"
                disabled={auditOffset + auditLimit >= auditTotal}
                onClick={() => onPageChange(auditOffset + auditLimit)}
              >
                Next →
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
