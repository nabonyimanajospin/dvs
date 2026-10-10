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

type VerificationItem = {
  document_id: string;
  outcome: string;
  ip: string | null;
  checked_at: string;
};

type VerificationPage = {
  total: number;
  limit: number;
  offset: number;
  summary: { total: number; verified: number; not_found: number; revoked: number };
  items: VerificationItem[];
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

const LIMIT = 50;

const OUTCOME_STYLE: Record<string, string> = {
  VERIFIED: "bg-green-100 text-green-800",
  NOT_FOUND: "bg-slate-100 text-slate-700",
  REVOKED: "bg-red-100 text-red-800",
  DISPUTED: "bg-orange-100 text-orange-800",
  EXPIRED: "bg-yellow-100 text-yellow-800",
  TAMPERED: "bg-red-200 text-red-900",
  ISSUER_SUSPENDED: "bg-red-100 text-red-800",
  ISSUER_ARCHIVED: "bg-amber-100 text-amber-800",
  KEY_REVOKED: "bg-red-100 text-red-800",
  STORAGE_UNAVAILABLE: "bg-amber-100 text-amber-800",
};

const OUTCOME_LABELS: Record<string, string> = {
  VERIFIED: "Verified",
  NOT_FOUND: "Not found",
  REVOKED: "Revoked",
  DISPUTED: "Disputed",
  EXPIRED: "Expired",
  TAMPERED: "Tampered",
  ISSUER_SUSPENDED: "Issuer suspended",
  ISSUER_ARCHIVED: "Issuer archived",
  KEY_REVOKED: "Signing key revoked",
  STORAGE_UNAVAILABLE: "Storage problem",
};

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
          <div className="grid gap-4 sm:grid-cols-4">
            <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
          </div>
        )}

        {data && (
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="card">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Total</p>
              <p className="mt-2 text-3xl font-bold text-brand-900">{data.summary.total}</p>
            </div>
            <div className="card">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Verified</p>
              <p className="mt-2 text-3xl font-bold text-green-700">{data.summary.verified}</p>
            </div>
            <div className="card">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Not Found</p>
              <p className="mt-2 text-3xl font-bold text-slate-600">{data.summary.not_found}</p>
            </div>
            <div className="card">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Revoked</p>
              <p className="mt-2 text-3xl font-bold text-red-700">{data.summary.revoked}</p>
            </div>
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
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 pr-4 font-medium">Document ID</th>
                      <th className="py-3 pr-4 font-medium">Outcome</th>
                      <th className="hidden py-3 pr-4 font-medium sm:table-cell">IP Address</th>
                      <th className="py-3 pr-4 font-medium">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((v, i) => (
                      <tr key={i} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-3 pr-4 font-mono text-xs text-slate-700">{v.document_id}</td>
                        <td className="py-3 pr-4">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${OUTCOME_STYLE[v.outcome] ?? "bg-slate-100 text-slate-700"}`}>
                            {OUTCOME_LABELS[v.outcome] ?? v.outcome}
                          </span>
                        </td>
                        <td className="hidden py-3 pr-4 text-slate-500 sm:table-cell">{v.ip ?? "—"}</td>
                        <td className="py-3 pr-4 text-slate-500">{new Date(v.checked_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</td>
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
