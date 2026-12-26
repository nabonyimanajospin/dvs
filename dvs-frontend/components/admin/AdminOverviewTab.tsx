"use client";

import InstitutionActivity from "@/components/admin/InstitutionActivity";
import PageHeader from "@/components/PageHeader";
import { describeAuditChain, type AuditChainPayload } from "@/lib/audit-chain-ui";
import type { SecurityAlerts } from "@/lib/services/admin";

export type AdminStats = {
  institutions: { total: number; pending: number; approved: number; suspended: number };
  documents: { total: number; active: number; revoked: number; disputed: number; pending_approval: number };
  verifications: { total: number; verified: number; not_found: number };
  recent_verifications: { document_id: string; outcome: string; ip: string | null; checked_at: string }[];
  emails?: { pending: number; failed: number; not_sent?: number };
};

// ─── helpers ─────────────────────────────────────────────────────────────────

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(iso).toLocaleDateString();
}

function maskIp(ip: string | null | undefined): string {
  // Mask last octet for privacy display: 192.168.1.42 → 192.168.1.x
  if (!ip) return "—"; // a check can arrive with no address recorded
  const parts = ip.split(".");
  if (parts.length === 4) return `${parts.slice(0, 3).join(".")}.x`;
  return ip;
}

function outcomeClass(outcome: string): string {
  if (outcome === "VERIFIED") return "badge badge-green";
  if (outcome === "REVOKED") return "badge badge-red";
  if (outcome === "NOT_FOUND") return "badge badge-slate";
  return "badge badge-amber";
}

// ─── StatCard ────────────────────────────────────────────────────────────────

type StatSegment = { label: string; value: number; colorClass: string };

function StatCard({
  label,
  total,
  segments,
}: {
  label: string;
  total: number;
  segments: StatSegment[];
}) {
  const nonZero = segments.filter((s) => s.value > 0);
  return (
    <div className="stat-card">
      <p className="text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</p>
      <p className="mt-2 text-3xl font-bold text-slate-900 tabular-nums">{total.toLocaleString()}</p>

      {/* Progress bar breakdown */}
      {total > 0 && (
        <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden>
          {segments.map((s) =>
            s.value > 0 ? (
              <div
                key={s.label}
                className={`h-full ${s.colorClass}`}
                style={{ width: `${(s.value / total) * 100}%` }}
              />
            ) : null
          )}
        </div>
      )}

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {nonZero.map((s) => (
          <span key={s.label} className="text-xs text-slate-500">
            <span className={`font-semibold ${s.colorClass.replace("bg-", "text-").replace("-500", "-700").replace("-400", "-600")}`}>
              {s.value}
            </span>{" "}
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── ChainVerificationPanel ──────────────────────────────────────────────────

function ChainVerificationPanel({
  chainStatus,
  verifyingChain,
  onVerifyChain,
}: {
  chainStatus: AuditChainPayload | null;
  verifyingChain: boolean;
  onVerifyChain: () => void;
}) {
  const chainView = chainStatus ? describeAuditChain(chainStatus) : null;
  const tone = chainView?.tone;
  const panelClass = !chainView ? "chain-idle" : tone === "protected" ? "chain-ok" : tone === "legacy" ? "chain-legacy" : "chain-fail";

  return (
    <div className={`${panelClass} flex flex-wrap items-start justify-between gap-4`}>
      <div className="flex items-start gap-3">
        {/* Trust icon */}
        <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
          tone === "protected"
            ? "bg-emerald-100 text-emerald-700"
            : tone === "legacy"
            ? "bg-amber-100 text-amber-800"
            : tone === "broken"
            ? "bg-red-100 text-red-700"
            : "bg-slate-100 text-slate-500"
        }`} aria-hidden>
          {verifyingChain ? (
            // Spinner
            <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
            </svg>
          ) : chainView ? (
            tone === "broken" ? (
              <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
              </svg>
            ) : (
              <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd" />
              </svg>
            )
          ) : (
            // Lock icon when idle
            <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
            </svg>
          )}
        </div>

        <div>
          <p className={`text-sm font-semibold ${
            tone === "protected" ? "text-emerald-900" : tone === "legacy" ? "text-amber-950" : tone === "broken" ? "text-red-900" : "text-slate-700"
          }`}>
            Audit log chain
          </p>
          {chainView ? (
            <>
              <p className={`mt-0.5 text-sm ${
                tone === "protected" ? "text-emerald-800" : tone === "legacy" ? "text-amber-900" : "text-red-800"
              }`}>
                {chainView.detail}
              </p>
              <p className={`mt-1 font-mono text-xs ${
                tone === "protected" ? "text-emerald-700" : tone === "legacy" ? "text-amber-800" : "text-red-700"
              }`}>
                {chainView.countLine} · {chainView.badge}
              </p>
              <p className="mt-2 text-xs text-slate-600">{chainView.tailNote}</p>
            </>
          ) : (
            <p className="mt-0.5 text-sm text-slate-500">
              Run a verification to confirm no audit records have been tampered with.
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        className="btn btn-outline text-sm shrink-0"
        onClick={onVerifyChain}
        disabled={verifyingChain}
        aria-label="Re-run cryptographic audit chain verification"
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
          "Re-verify Chain"
        )}
      </button>
    </div>
  );
}

// ─── SecurityPanel ───────────────────────────────────────────────────────────

type AdminSecurityPanelProps = {
  alerts: SecurityAlerts;
  verifyingChain: boolean;
  onVerifyChain: () => void;
};

export function AdminSecurityPanel({ alerts, verifyingChain, onVerifyChain }: AdminSecurityPanelProps) {
  const metrics = [
    {
      label: "Failed Logins",
      value: alerts.failed_logins_today,
      sub: "Today (UTC)",
      urgent: alerts.failed_logins_today > 10,
      warn: alerts.failed_logins_today > 0,
    },
    {
      label: "Login Blocks",
      value: alerts.login_blocks_today,
      sub: "Brute-force protection",
      urgent: alerts.login_blocks_today > 0,
      warn: false,
    },
    {
      label: "Tampered Checks",
      value: alerts.tampered_verifications_today,
      sub: "Verification outcomes",
      urgent: alerts.tampered_verifications_today > 0,
      warn: false,
    },
    {
      label: "Invalid Lookups",
      value: alerts.not_found_verifications_today,
      sub: "Possible probing",
      urgent: false,
      warn: alerts.not_found_verifications_today > 50,
    },
  ];

  return (
    <div className="card space-y-4">
      <PageHeader as="h2"
        title="Security & Integrity"
        subtitle="Platform security signals refreshed on each page load."
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((m) => (
          <div
            key={m.label}
            className={`rounded-lg border p-4 ${
              m.urgent
                ? "border-red-200 bg-red-50"
                : m.warn
                ? "border-amber-200 bg-amber-50"
                : "border-slate-200 bg-slate-50"
            }`}
          >
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-slate-500">{m.label}</p>
            <p
              className={`mt-2 text-2xl font-bold tabular-nums ${
                m.urgent ? "text-red-700" : m.warn ? "text-amber-700" : "text-slate-900"
              }`}
            >
              {m.value.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500">{m.sub}</p>
          </div>
        ))}
      </div>

      <ChainVerificationPanel
        chainStatus={alerts.audit_chain}
        verifyingChain={verifyingChain}
        onVerifyChain={onVerifyChain}
      />
    </div>
  );
}

// ─── AdminOverviewTab ─────────────────────────────────────────────────────────

type AdminOverviewTabProps = {
  stats: AdminStats | null;
  securityAlerts: SecurityAlerts | null;
  verifyingChain: boolean;
  onVerifyChain: () => void;
  onRetry?: () => void;
};

export default function AdminOverviewTab({
  stats,
  securityAlerts,
  verifyingChain,
  onVerifyChain,
  onRetry,
}: AdminOverviewTabProps) {
  return (
    <div className="space-y-6">
      {stats ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard
            label="Institutions"
            total={stats.institutions.total}
            segments={[
              { label: "approved", value: stats.institutions.approved, colorClass: "bg-emerald-500" },
              { label: "pending", value: stats.institutions.pending, colorClass: "bg-amber-400" },
              { label: "suspended", value: stats.institutions.suspended, colorClass: "bg-red-400" },
            ]}
          />
          <StatCard
            label="Documents"
            total={stats.documents.total}
            segments={[
              { label: "active", value: stats.documents.active, colorClass: "bg-emerald-500" },
              { label: "pending", value: stats.documents.pending_approval ?? 0, colorClass: "bg-brand-400" },
              { label: "disputed", value: stats.documents.disputed ?? 0, colorClass: "bg-orange-400" },
              { label: "revoked", value: stats.documents.revoked, colorClass: "bg-red-400" },
            ]}
          />
          <StatCard
            label="Verifications"
            total={stats.verifications.total}
            segments={[
              { label: "verified", value: stats.verifications.verified, colorClass: "bg-emerald-500" },
              { label: "not found", value: stats.verifications.not_found, colorClass: "bg-slate-300" },
            ]}
          />
        </div>
      ) : (
        <div className="card flex flex-col items-center justify-center py-10 text-center border-dashed border-slate-300">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
            <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
            </svg>
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-700">Platform statistics currently unavailable</p>
          <p className="mt-1 text-xs text-slate-400 max-w-sm">
            Could not fetch real-time counts for institutions, documents, and verifications.
          </p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 btn btn-outline text-xs py-1.5 px-3.5"
            >
              Retry Statistics
            </button>
          )}
        </div>
      )}

      {stats?.emails && stats.emails.failed > 0 && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50/70 p-4 text-sm text-red-800">
          <p className="font-semibold">
            {stats.emails.failed} {stats.emails.failed === 1 ? "email" : "emails"} could not be delivered
          </p>
          <p className="mt-1 text-xs text-red-700">
            Each was tried three times. Check the mail settings (SMTP host, user and password) and contact the
            affected people another way.
          </p>
        </div>
      )}

      {securityAlerts ? (
        <AdminSecurityPanel
          alerts={securityAlerts}
          verifyingChain={verifyingChain}
          onVerifyChain={onVerifyChain}
        />
      ) : (
        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-amber-800 text-sm">
            <svg className="h-5 w-5 text-amber-600 shrink-0" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
            </svg>
            <span>Security alerts and audit chain status are currently unavailable.</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {stats && stats.recent_verifications.length > 0 && (
        <div className="card">
          <PageHeader as="h2" title="Recent Verifications" subtitle="Last 10 verification attempts on the platform." />
          <div className="mt-4 overflow-x-auto">
            <table className="table-stack min-w-full text-sm">
              <thead>
                <tr>
                  <th>Document ID</th>
                  <th>Outcome</th>
                  <th>IP</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {stats.recent_verifications.map((v, i) => (
                  <tr key={i}>
                    <td data-label="Document ID" className="font-mono text-xs text-slate-700">{v.document_id}</td>
                    <td data-label="Outcome">
                      <span className={outcomeClass(v.outcome)}>{v.outcome}</span>
                    </td>
                    <td data-label="IP" className="font-mono text-xs text-slate-500" title={v.ip ?? undefined}>{maskIp(v.ip)}</td>
                    <td data-label="When" className="text-slate-500" title={new Date(v.checked_at).toLocaleString()}>
                      {relativeTime(v.checked_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {stats && stats.recent_verifications.length === 0 && (
        <div className="card flex flex-col items-center py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400" aria-hidden>
            <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 15.803m10.607 0A7.5 7.5 0 0 1 5.196 15.803" />
            </svg>
          </div>
          <p className="mt-3 text-sm font-medium text-slate-600">No verifications yet</p>
          <p className="mt-1 text-xs text-slate-400">Verification attempts will appear here once members of the public start checking documents.</p>
        </div>
      )}

      <InstitutionActivity />
    </div>
  );
}
