"use client";

import PageHeader from "@/components/PageHeader";
import type { SecurityAlerts } from "@/lib/services/admin";

type AdminStats = {
  institutions: { total: number; pending: number; approved: number; suspended: number };
  documents: { total: number; active: number; revoked: number; disputed: number; pending_approval: number };
  verifications: { total: number; verified: number; not_found: number };
  recent_verifications: { document_id: string; outcome: string; ip: string; checked_at: string }[];
};

type AdminSecurityPanelProps = {
  alerts: SecurityAlerts;
  verifyingChain: boolean;
  onVerifyChain: () => void;
};

export function AdminSecurityPanel({ alerts, verifyingChain, onVerifyChain }: AdminSecurityPanelProps) {
  return (
    <div className="card">
      <PageHeader
        title="Security & Integrity"
        subtitle="Today's platform security signals and audit log chain status."
      />
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Failed Logins</p>
          <p className={`mt-2 text-2xl font-bold ${alerts.failed_logins_today > 0 ? "text-amber-700" : "text-slate-900"}`}>
            {alerts.failed_logins_today}
          </p>
          <p className="mt-1 text-xs text-slate-500">Today (UTC)</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Login Blocks</p>
          <p className={`mt-2 text-2xl font-bold ${alerts.login_blocks_today > 0 ? "text-red-700" : "text-slate-900"}`}>
            {alerts.login_blocks_today}
          </p>
          <p className="mt-1 text-xs text-slate-500">Brute-force protection</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Tampered Checks</p>
          <p className={`mt-2 text-2xl font-bold ${alerts.tampered_verifications_today > 0 ? "text-red-700" : "text-green-700"}`}>
            {alerts.tampered_verifications_today}
          </p>
          <p className="mt-1 text-xs text-slate-500">Verification outcomes</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Invalid Lookups</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">{alerts.not_found_verifications_today}</p>
          <p className="mt-1 text-xs text-slate-500">Possible probing</p>
        </div>
      </div>
      <div className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
        alerts.audit_chain.status === "ok"
          ? "border-green-200 bg-green-50"
          : "border-red-200 bg-red-50"
      }`}>
        <div>
          <p className="text-sm font-semibold text-slate-900">Audit Log Chain</p>
          <p className={`mt-1 text-sm ${
            alerts.audit_chain.status === "ok" ? "text-green-800" : "text-red-800"
          }`}>
            {alerts.audit_chain.status === "ok" ? "OK —" : "Failed —"} {alerts.audit_chain.message}
            {alerts.audit_chain.checked > 0 && ` (${alerts.audit_chain.checked} entries)`}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-outline text-sm"
          onClick={onVerifyChain}
          disabled={verifyingChain}
        >
          {verifyingChain ? "Re-checking..." : "Re-check Chain"}
        </button>
      </div>
    </div>
  );
}

type AdminOverviewTabProps = {
  stats: AdminStats | null;
  securityAlerts: SecurityAlerts | null;
  verifyingChain: boolean;
  onVerifyChain: () => void;
};

export default function AdminOverviewTab({
  stats,
  securityAlerts,
  verifyingChain,
  onVerifyChain,
}: AdminOverviewTabProps) {
  return (
    <div className="space-y-6">
      {securityAlerts && (
        <AdminSecurityPanel
          alerts={securityAlerts}
          verifyingChain={verifyingChain}
          onVerifyChain={onVerifyChain}
        />
      )}
      {stats && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="card">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Institutions</p>
            <p className="mt-2 text-3xl font-bold text-brand-900">{stats.institutions.total}</p>
            <div className="mt-2 flex gap-3 text-xs text-slate-500">
              <span className="text-green-600">{stats.institutions.approved} approved</span>
              <span className="text-amber-600">{stats.institutions.pending} pending</span>
              <span className="text-red-600">{stats.institutions.suspended} suspended</span>
            </div>
          </div>
          <div className="card">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Documents</p>
            <p className="mt-2 text-3xl font-bold text-brand-900">{stats.documents.total}</p>
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">
              <span className="text-green-600">{stats.documents.active} active</span>
              <span className="text-red-600">{stats.documents.revoked} revoked</span>
              {(stats.documents.disputed ?? 0) > 0 && <span className="text-orange-600">{stats.documents.disputed} disputed</span>}
              {(stats.documents.pending_approval ?? 0) > 0 && <span className="text-blue-600">{stats.documents.pending_approval} pending</span>}
            </div>
          </div>
          <div className="card">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Verifications</p>
            <p className="mt-2 text-3xl font-bold text-brand-900">{stats.verifications.total}</p>
            <div className="mt-2 flex gap-3 text-xs text-slate-500">
              <span className="text-green-600">{stats.verifications.verified} verified</span>
              <span className="text-slate-500">{stats.verifications.not_found} not found</span>
            </div>
          </div>
        </div>
      )}
      {stats && stats.recent_verifications.length > 0 && (
        <div className="card">
          <PageHeader title="Recent Verifications" subtitle="Last 10 verification attempts on the platform." />
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 pr-4 text-left font-medium">Document ID</th>
                  <th className="py-3 pr-4 text-left font-medium">Outcome</th>
                  <th className="py-3 pr-4 text-left font-medium">IP</th>
                  <th className="py-3 pr-4 text-left font-medium">Time</th>
                </tr>
              </thead>
              <tbody>
                {stats.recent_verifications.map((v, i) => (
                  <tr key={i} className="border-b border-slate-100 last:border-b-0">
                    <td className="py-3 pr-4 font-mono text-xs">{v.document_id}</td>
                    <td className="py-3 pr-4">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                        v.outcome === "VERIFIED" ? "bg-green-100 text-green-800" :
                        v.outcome === "NOT_FOUND" ? "bg-slate-100 text-slate-700" :
                        "bg-red-100 text-red-800"
                      }`}>{v.outcome}</span>
                    </td>
                    <td className="py-3 pr-4 text-slate-500">{v.ip}</td>
                    <td className="py-3 pr-4 text-slate-500">{new Date(v.checked_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export type { AdminStats };
