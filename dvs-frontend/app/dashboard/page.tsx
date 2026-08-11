"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton, TableSkeleton } from "@/components/Skeleton";
import StatusBadge from "@/components/StatusBadge";
import OnboardingChecklist from "@/components/dashboard/OnboardingChecklist";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { canRegisterDocuments } from "@/lib/services/auth";
import { listDocuments, type DocumentListItem } from "@/lib/services/documents";
import { apiFetchWithAuth } from "@/lib/api";
import { showToast } from "@/lib/toast";

type DocStats = {
  total: number;
  active: number;
  revoked: number;
  disputed: number;
  pending_approval: number;
  expired: number;
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

export default function DashboardPage() {
  const { user: currentUser } = useDashboardAuth();
  const [stats, setStats] = useState<DocStats | null>(null);
  const [recentDocuments, setRecentDocuments] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadDashboard() {
      setLoading(true);
      try {
        const [statsRes, docs] = await Promise.all([
          apiFetchWithAuth<ApiEnvelope<DocStats>>("/documents/stats"),
          listDocuments(),
        ]);
        if (statsRes.success) setStats(statsRes.data);
        setRecentDocuments(docs.slice(0, 5));
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to load dashboard data.", "error");
      } finally {
        setLoading(false);
      }
    }
    void loadDashboard();
  }, [currentUser.id]);

  const isAuditor = currentUser?.role === "auditor";
  const isAdmin = currentUser?.role === "institution_admin";

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-5">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-400 hover:text-brand-700 transition-colors">
          <svg className="h-3.5 w-3.5" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 1L3 6l5 5"/></svg>
          Back to Public Site
        </Link>

        <div className="card">
          <PageHeader
            title="Institution Dashboard"
            subtitle="Monitor your institution's documents and take quick actions."
            action={
              canRegisterDocuments(currentUser.role)
                ? <Link href="/dashboard/documents/new" className="btn btn-primary">+ Issue New Document</Link>
                : undefined
            }
          />

          {isAdmin && currentUser.institution_id && stats && (
            <div className="mt-2 mb-5">
              <OnboardingChecklist
                institutionId={currentUser.institution_id}
                documentCount={stats.total}
              />
            </div>
          )}

          {/* Stat cards */}
          {loading && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
            </div>
          )}
          {!loading && stats && (
            <div className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {/* Total */}
              <div className="stat-card border-l-4 border-brand-500">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Total Documents</p>
                <p className="mt-2 text-3xl font-bold text-slate-900">{stats.total}</p>
                <p className="mt-1 text-xs text-slate-400">all time</p>
              </div>
              {/* Active */}
              <div className="stat-card border-l-4 border-emerald-500">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Active</p>
                <p className="mt-2 text-3xl font-bold text-emerald-700">{stats.active}</p>
                <p className="mt-1 text-xs text-slate-400">publicly verifiable</p>
              </div>
              {/* Pending */}
              <div className={`stat-card border-l-4 ${stats.pending_approval > 0 ? "border-blue-500" : "border-slate-200"}`}>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Pending Approval</p>
                <p className={`mt-2 text-3xl font-bold ${stats.pending_approval > 0 ? "text-blue-700" : "text-slate-400"}`}>{stats.pending_approval}</p>
                {stats.pending_approval > 0 && isAdmin && (
                  <Link href="/dashboard/documents/pending" className="mt-2 inline-flex text-xs font-semibold text-blue-600 hover:text-blue-800 transition-colors">
                    Review now →
                  </Link>
                )}
              </div>
              {/* Revoked */}
              <div className={`stat-card border-l-4 ${stats.revoked > 0 ? "border-red-400" : "border-slate-200"}`}>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Revoked</p>
                <p className={`mt-2 text-3xl font-bold ${stats.revoked > 0 ? "text-red-600" : "text-slate-400"}`}>{stats.revoked}</p>
                {stats.disputed > 0 && (
                  <p className="mt-1 text-xs text-orange-600 font-medium">{stats.disputed} disputed</p>
                )}
              </div>
            </div>
          )}

          {/* Tip */}
          {!loading && (
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-brand-100 bg-brand-50/60 p-4">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700 text-sm font-bold">
                💡
              </span>
              <div className="text-sm">
                <p className="font-semibold text-brand-800">Next step</p>
                <p className="mt-0.5 text-brand-700">
                  {canRegisterDocuments(currentUser.role)
                    ? "Register a document, upload the certificate PDF, and DDVS will stamp it with a QR code."
                    : "Review pending approvals or browse documents to verify their status."}
                </p>
              </div>
            </div>
          )}

          {/* Quick actions */}
          {!loading && (
            <div className="mt-5">
              <p className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-400">Quick actions</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Link href="/dashboard/documents" className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 transition-all">
                  <span className="text-lg">📄</span><span>All Documents</span>
                </Link>
                {canRegisterDocuments(currentUser.role) && (
                  <Link href="/dashboard/documents/new" className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 transition-all">
                    <span className="text-lg">✏️</span><span>Register Document</span>
                  </Link>
                )}
                {isAdmin && (
                  <Link href="/dashboard/documents/pending" className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 transition-all">
                    <span className="text-lg">⏳</span>
                    <span>Pending Approvals{stats && stats.pending_approval > 0 && <span className="ml-1.5 rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">{stats.pending_approval}</span>}</span>
                  </Link>
                )}
                <Link href="/dashboard/students" className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 transition-all">
                  <span className="text-lg">🎓</span><span>Students</span>
                </Link>
                <Link href="/dashboard/audit-logs" className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 transition-all">
                  <span className="text-lg">📋</span><span>Audit Logs</span>
                </Link>
                {isAdmin && (
                  <Link href="/dashboard/settings" className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 transition-all">
                    <span className="text-lg">⚙️</span><span>Settings</span>
                  </Link>
                )}
              </div>
            </div>
          )}

          {!loading && isAuditor && (
            <div className="mt-4 alert alert-info">
              You have read-only access. You can view all documents but cannot register or revoke.
            </div>
          )}
        </div>

        {loading && (
          <div className="card">
            <PageHeader title="Recent Documents" subtitle="Latest records registered by your institution." />
            <div className="mt-4"><TableSkeleton rows={4} /></div>
          </div>
        )}

        {!loading && (
          <div className="card">
            <PageHeader title="Recent Documents" subtitle="Latest records registered by your institution." />
            {recentDocuments.length === 0 ? (
              <EmptyState
                icon="📄"
                title="No documents registered yet"
                message="Start by registering the first trusted document record for your institution."
                actionLabel={canRegisterDocuments(currentUser.role) ? "Register Document" : "View Documents"}
                actionHref={canRegisterDocuments(currentUser.role) ? "/dashboard/documents/new" : "/dashboard/documents"}
              />
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 pr-4 font-medium">Document ID</th>
                      <th className="py-3 pr-4 font-medium">Holder</th>
                      <th className="py-3 pr-4 font-medium">Type</th>
                      <th className="py-3 pr-4 font-medium">Grade</th>
                      <th className="py-3 pr-4 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentDocuments.map((item) => (
                      <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-3 pr-4 font-mono text-xs text-slate-700">{item.public_document_id}</td>
                        <td className="py-3 pr-4 text-slate-800">{item.holder_name}</td>
                        <td className="py-3 pr-4 text-slate-800">{item.document_type}</td>
                        <td className="py-3 pr-4 text-slate-800">{item.grade_class ?? <span className="text-slate-400">—</span>}</td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={
                            item.status === "active" ? "VALID" :
                            item.status === "pending_approval" ? "PENDING_APPROVAL" :
                            item.status === "disputed" ? "DISPUTED" :
                            item.status === "expired" ? "EXPIRED" : "REVOKED"
                          } />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
