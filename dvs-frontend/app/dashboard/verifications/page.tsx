"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton, TableSkeleton } from "@/components/Skeleton";
import EmptyState from "@/components/EmptyState";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { apiFetchWithAuth } from "@/lib/api";
import { getEffectiveRole } from "@/lib/services/auth";
import { useDebounce } from "use-debounce";
import LogFilters from "@/components/dashboard/LogFilters";
import { dateRangeProblem, EMPTY_LOG_FILTERS, hasActiveFilters, logFilterParams, type LogFilterValues } from "@/lib/log-filters";
import { showToast } from "@/lib/toast";
import { OUTCOME_LABELS, OUTCOME_STYLE, methodLabel } from "@/lib/outcomes";

type VerificationItem = {
  document_id: string;
  outcome: string;
  method?: string | null;
  ip: string | null;
  checked_at: string;
};

type VerificationPage = {
  total: number;
  limit: number;
  offset: number;
  summary: { total: number; verified: number; not_found: number; revoked: number; tampered: number; disputed: number; expired: number; other: number };
  items: VerificationItem[];
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

const LIMIT = 50;

const OUTCOME_CHOICES = Object.entries(OUTCOME_LABELS).map(([value, label]) => ({ value, label }));

export default function VerificationAnalyticsPage() {
  const router = useRouter();
  const { user: currentUser } = useDashboardAuth();
  const [data, setData] = useState<VerificationPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [filters, setFilters] = useState<LogFilterValues>(EMPTY_LOG_FILTERS);
  const [appliedFilters] = useDebounce(filters, 300);
  const latestRequest = useRef(0);
  const filtered = hasActiveFilters(appliedFilters);

  async function load(newOffset = 0, active: LogFilterValues = appliedFilters) {
    if (dateRangeProblem(active)) return; // the form already explains the problem
    const requestId = ++latestRequest.current;
    setLoading(true);
    if (getEffectiveRole(currentUser) === "auditor") {
      setLoading(false);
      return;
    }
    try {
      const params = logFilterParams(active);
      params.set("limit", String(LIMIT));
      params.set("offset", String(newOffset));
      const res = await apiFetchWithAuth<ApiEnvelope<VerificationPage>>(`/documents/verifications?${params.toString()}`);
      if (requestId !== latestRequest.current) return; // a newer search replaced this one
      if (res.success) {
        setData(res.data);
        setOffset(newOffset);
      }
    } catch (err) {
      if (requestId !== latestRequest.current) return;
      showToast(err instanceof Error ? err.message : "Failed to load verification data.", "error");
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (getEffectiveRole(currentUser) === "auditor") {
      router.replace("/dashboard");
      return;
    }
    void load(0, appliedFilters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, router, appliedFilters]);

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="card">
          <PageHeader
            title="Verification Analytics"
            subtitle="See every time someone verified a document issued by your institution."
          />
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/dashboard" className="btn btn-outline">Back to Dashboard</Link>
          </div>
        </div>

        {loading && !data && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
          </div>
        )}

        {data && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Verification results summary">
            {([
              ["", "Total", data.summary.total, "text-brand-900"],
              ["VERIFIED", "Verified", data.summary.verified, "text-green-700"],
              ["TAMPERED", "Tampered", data.summary.tampered, "text-red-700"],
              ["REVOKED", "Revoked", data.summary.revoked, "text-red-700"],
              ["DISPUTED", "Disputed", data.summary.disputed, "text-amber-700"],
              ["NOT_FOUND", "Not found", data.summary.not_found, "text-slate-600"],
              ...(data.summary.expired > 0 ? [["EXPIRED", "Expired", data.summary.expired, "text-amber-700"] as const] : []),
              ...(data.summary.other > 0 ? [["", "Other", data.summary.other, "text-slate-600"] as const] : []),
            ] as readonly (readonly [string, string, number, string])[]).map(([outcome, label, value, tone]) => (
              <button
                key={label}
                type="button"
                disabled={!outcome}
                aria-pressed={Boolean(outcome) && filters.outcome === outcome}
                onClick={() => setFilters({ ...filters, outcome: filters.outcome === outcome ? "" : outcome })}
                className={`card text-left transition ${outcome ? "hover:border-brand-300" : "cursor-default"} ${outcome && filters.outcome === outcome ? "ring-2 ring-brand-500" : ""}`}
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
                <p className={`mt-2 text-3xl font-bold ${tone}`}>{value}</p>
              </button>
            ))}
          </div>
        )}

        <div className="card">
          <LogFilters
            value={filters}
            onChange={setFilters}
            searchLabel="Search verifications by document ID"
            searchPlaceholder="Search by document ID…"
            outcomes={OUTCOME_CHOICES}
          />

          {loading && !data && <div className="mt-4"><TableSkeleton rows={5} /></div>}

          {data && data.items.length === 0 && !loading && (
            <EmptyState
              title={filtered ? "No verifications match these filters" : "No verifications yet"}
              message={
                filtered
                  ? "Try a wider date range or clear the filters."
                  : "Nobody has verified your documents yet. This page will update automatically."
              }
            />
          )}

          {data && data.items.length > 0 && (
            <div className={`mt-4 transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
              <div className="overflow-x-auto">
                <table className="table-stack min-w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 pr-4 font-medium">Document ID</th>
                      <th className="py-3 pr-4 font-medium">Outcome</th>
                      <th className="py-3 pr-4 font-medium">How</th>
                      <th className="py-3 pr-4 font-medium">IP Address</th>
                      <th className="py-3 pr-4 font-medium">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((v, i) => (
                      <tr key={i} className="border-b border-slate-100 last:border-b-0">
                        <td data-label="Document ID" className="py-3 pr-4 font-mono text-xs text-slate-700">{v.document_id}</td>
                        <td data-label="Outcome" className="py-3 pr-4">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${OUTCOME_STYLE[v.outcome] ?? "bg-slate-100 text-slate-700"}`}>
                            {OUTCOME_LABELS[v.outcome] ?? v.outcome}
                          </span>
                        </td>
                        <td data-label="How" className="py-3 pr-4 text-slate-600">{methodLabel(v.method)}</td>
                        <td data-label="IP address" className="py-3 pr-4 text-slate-500">{v.ip ?? "—"}</td>
                        <td data-label="Time" className="py-3 pr-4 text-slate-500">{new Date(v.checked_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
                <span>{filtered ? `${data.total} matching verification attempts` : `${data.total} total verification attempts`}</span>
                <div className="flex gap-2">
                  <button
                    className="btn btn-outline text-xs"
                    disabled={offset === 0}
                    onClick={() => void load(Math.max(0, offset - LIMIT), appliedFilters)}
                  >
                    ← Previous
                  </button>
                  <button
                    className="btn btn-outline text-xs"
                    disabled={offset + LIMIT >= data.total}
                    onClick={() => void load(offset + LIMIT, appliedFilters)}
                  >
                    Next →
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
