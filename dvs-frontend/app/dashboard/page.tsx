"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton, TableSkeleton } from "@/components/Skeleton";
import StatusBadge from "@/components/StatusBadge";
import { canRegisterDocuments, resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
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
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [stats, setStats] = useState<DocStats | null>(null);
  const [recentDocuments, setRecentDocuments] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadDashboard() {
      setLoading(true);
      const user = await resolveCurrentUser();
      if (!user) { router.replace("/login"); return; }
      if (user.role === "institution_admin" && user.terms_agreed === false) {
        router.replace("/dashboard/terms");
        return;
      }
      setCurrentUser(user);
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
  }, []);

  const isAuditor = currentUser?.role === "auditor";
  const isAdmin = currentUser?.role === "institution_admin";

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-4">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-brand-700 transition-colors">
          <span>←</span> Back to Public Site
        </Link>

        <div className="card">
          <PageHeader
            title="Institution Dashboard"
            subtitle="Monitor your institution's documents and take quick actions."
          />
          {loading && (
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <CardSkeleton /><CardSkeleton /><CardSkeleton />
            </div>
          )}
          {!loading && currentUser && stats && (
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Role</p>
                <p className="mt-2 text-lg font-semibold text-slate-900">{currentUser.role.replace("_", " ")}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Active Documents</p>
                <p className="mt-2 text-lg font-semibold text-slate-900">{stats.active}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Revoked Documents</p>
                <p className="mt-2 text-lg font-semibold text-slate-900">{stats.revoked}</p>
              </div>
              {stats.pending_approval > 0 && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-blue-500">Pending Approval</p>
                  <p className="mt-2 text-lg font-semibold text-blue-900">{stats.pending_approval}</p>
                </div>
              )}
              {stats.disputed > 0 && (
                <div className="rounded-lg border border-orange-200 bg-orange-50 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-orange-500">Disputed Documents</p>
                  <p className="mt-2 text-lg font-semibold text-orange-900">{stats.disputed}</p>
                </div>
              )}
              {stats.expired > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-amber-500">Expired Documents</p>
                  <p className="mt-2 text-lg font-semibold text-amber-900">{stats.expired}</p>
                </div>
              )}
            </div>
          )}
          {!loading && currentUser && (
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/dashboard/documents" className="btn btn-outline">View Registered Documents</Link>
              {canRegisterDocuments(currentUser.role) && (
                <Link href="/dashboard/documents/new" className="btn btn-primary">Register New Document</Link>
              )}
              {canRegisterDocuments(currentUser.role) && (
                <Link href="/dashboard/documents/bulk" className="btn btn-outline">Bulk Register</Link>
              )}
              <Link href="/dashboard/students" className="btn btn-outline">Manage Students</Link>
              {canRegisterDocuments(currentUser.role) && (
                <Link href="/dashboard/students/bulk" className="btn btn-outline">Bulk Import Students</Link>
              )}
              <Link href="/dashboard/audit-logs" className="btn btn-outline">View Audit Logs</Link>
              {!isAuditor && (
                <Link href="/dashboard/verifications" className="btn btn-outline">Verification Analytics</Link>
              )}
              {isAdmin && (
                <Link href="/dashboard/users" className="btn btn-outline">Manage Users</Link>
              )}
              {isAdmin && stats && stats.pending_approval > 0 && (
                <Link href="/dashboard/documents/pending" className="btn btn-primary">
                  Review Pending ({stats.pending_approval})
                </Link>
              )}
              {isAdmin && (!stats || stats.pending_approval === 0) && (
                <Link href="/dashboard/documents/pending" className="btn btn-outline">Pending Approvals</Link>
              )}
              {isAdmin && (
                <Link href="/dashboard/settings" className="btn btn-outline">Institution Settings</Link>
              )}
              {isAdmin && (
                <Link href="/dashboard/terms?view=1" className="btn btn-outline text-xs text-slate-500">View Terms</Link>
              )}
              {isAuditor && (
                <div className="mt-2 w-full rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-700">
                  You have read-only access. You can view all documents but cannot register or revoke.
                </div>
              )}
            </div>
          )}
        </div>

        {loading && (
          <div className="card">
            <PageHeader title="Recent Documents" subtitle="Latest records registered by your institution." />
            <div className="mt-4"><TableSkeleton rows={4} /></div>
          </div>
        )}

        {!loading && currentUser && (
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
