"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton, TableSkeleton } from "@/components/Skeleton";
import EmptyState from "@/components/EmptyState";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { apiFetchWithAuth } from "@/lib/api";
import { getEffectiveRole } from "@/lib/services/auth";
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
};

export default function VerificationAnalyticsPage() {
  const router = useRouter();
  const { user: currentUser } = useDashboardAuth();
  const [data, setData] = useState<VerificationPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);

  async function load(newOffset = 0) {
    setLoading(true);
    if (getEffectiveRole(currentUser) === "auditor") {
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<VerificationPage>>(
        `/documents/verifications?limit=${LIMIT}&offset=${newOffset}`
      );
      if (res.success) {
        setData(res.data);
        setOffset(newOffset);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load verification data.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (getEffectiveRole(currentUser) === "auditor") {
      router.replace("/dashboard");
      return;
    }
    void load(0);
  }, [currentUser, router]);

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
          {loading && <TableSkeleton rows={5} />}

          {!loading && data && data.items.length === 0 && (
            <EmptyState
              title="No verifications yet"
              message="Nobody has verified your institution's documents yet. This page will update automatically."
            />
          )}

          {!loading && data && data.items.length > 0 && (
            <>
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 pr-4 font-medium">Document ID</th>
                      <th className="py-3 pr-4 font-medium">Outcome</th>
                      <th className="py-3 pr-4 font-medium">IP Address</th>
                      <th className="py-3 pr-4 font-medium">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((v, i) => (
                      <tr key={i} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-3 pr-4 font-mono text-xs text-slate-700">{v.document_id}</td>
                        <td className="py-3 pr-4">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${OUTCOME_STYLE[v.outcome] ?? "bg-slate-100 text-slate-700"}`}>
                            {v.outcome}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-slate-500">{v.ip ?? "—"}</td>
                        <td className="py-3 pr-4 text-slate-500">{new Date(v.checked_at).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
                <span>{data.total} total verification attempts</span>
                <div className="flex gap-2">
                  <button
                    className="btn btn-outline text-xs"
                    disabled={offset === 0}
                    onClick={() => void load(Math.max(0, offset - LIMIT))}
                  >
                    ← Previous
                  </button>
                  <button
                    className="btn btn-outline text-xs"
                    disabled={offset + LIMIT >= data.total}
                    onClick={() => void load(offset + LIMIT)}
                  >
                    Next →
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
