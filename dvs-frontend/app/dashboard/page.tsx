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
import { listDocumentPage, type DocumentListItem } from "@/lib/services/documents";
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
        const [statsRes, docsPage] = await Promise.all([
          apiFetchWithAuth<ApiEnvelope<DocStats>>("/documents/stats"),
          listDocumentPage({ limit: 5, offset: 0 }),
        ]);
        if (statsRes.success) setStats(statsRes.data);
        setRecentDocuments(docsPage.items);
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
  const canIssue = canRegisterDocuments(currentUser.role);

  const workflowSteps = [
    {
      step: "1",
      title: "Upload the document",
      text: "Start with the certificate or official PDF that needs DDVS stamps and verification security.",
      href: "/dashboard/documents/new",
      cta: "Upload PDF",
    },
    {
      step: "2",
      title: "Identify the holder",
      text: "Find or create the student profile, or issue the document without a profile when appropriate.",
      href: "/dashboard/documents/new",
      cta: "Open wizard",
    },
    {
      step: "3",
      title: "Stamp and share",
      text: "DDVS generates the secure record, stamped PDF, QR code, and public verification page.",
      href: isAdmin ? "/dashboard/documents/pending" : "/dashboard/documents",
      cta: isAdmin ? "Review queue" : "View documents",
    },
  ];

  return (
    <div className="container-page">
      <div className="mx-auto max-w-6xl space-y-5">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-400 transition-colors hover:text-brand-700">
          <span aria-hidden="true">&lt;</span>
          Back to Public Site
        </Link>

        <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <PageHeader
            title="Institution Workspace"
            subtitle="Upload institutional documents, let DDVS stamp and secure them, then manage verification from one place."
            action={canIssue ? <Link href="/dashboard/documents/new" className="btn btn-primary">Upload document</Link> : undefined}
          />

          {isAdmin && currentUser.institution_id && stats && (
            <div className="mt-2 mb-5">
              <OnboardingChecklist institutionId={currentUser.institution_id} documentCount={stats.total} />
            </div>
          )}

          {!isAdmin && !isAuditor && stats && stats.total === 0 && (
            <div className="mt-2 mb-5 rounded-xl border border-brand-200 bg-brand-50/70 p-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-brand-900">Welcome to your Registrar Workspace</h3>
                  <p className="mt-1 text-xs text-brand-700 max-w-xl">
                    No documents have been registered yet. You can draft and submit credential records for approval. Once submitted, your institution admin will review and apply digital signatures.
                  </p>
                </div>
                {canIssue && (
                  <Link href="/dashboard/documents/new" className="btn btn-primary text-xs shrink-0 whitespace-nowrap">
                    Submit First Document
                  </Link>
                )}
              </div>
            </div>
          )}

          {loading && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
            </div>
          )}

          {!loading && stats && (
            <div className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="stat-card border-l-4 border-brand-500">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Total Documents</p>
                <p className="mt-2 text-3xl font-bold text-slate-900">{stats.total}</p>
                <p className="mt-1 text-xs text-slate-400">all time</p>
              </div>
              <div className="stat-card border-l-4 border-emerald-500">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Active</p>
                <p className="mt-2 text-3xl font-bold text-emerald-700">{stats.active}</p>
                <p className="mt-1 text-xs text-slate-400">publicly verifiable</p>
              </div>
              <div className={`stat-card border-l-4 ${stats.pending_approval > 0 ? "border-blue-500" : "border-slate-200"}`}>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Pending Approval</p>
                <p className={`mt-2 text-3xl font-bold ${stats.pending_approval > 0 ? "text-blue-700" : "text-slate-400"}`}>{stats.pending_approval}</p>
                {stats.pending_approval > 0 && isAdmin && (
                  <Link href="/dashboard/documents/pending" className="mt-2 inline-flex text-xs font-semibold text-blue-600 transition-colors hover:text-blue-800">
                    Review now -&gt;
                  </Link>
                )}
              </div>
              <div className={`stat-card border-l-4 ${stats.revoked > 0 ? "border-red-400" : "border-slate-200"}`}>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Revoked</p>
                <p className={`mt-2 text-3xl font-bold ${stats.revoked > 0 ? "text-red-600" : "text-slate-400"}`}>{stats.revoked}</p>
                {stats.disputed > 0 && (
                  <p className="mt-1 text-xs font-medium text-orange-600">{stats.disputed} disputed</p>
                )}
              </div>
            </div>
          )}

          {!loading && canIssue && (
            <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Recommended daily flow</p>
                  <p className="mt-1 text-sm text-slate-600">Work from left to right: upload the PDF, connect the holder, then stamp, approve, and share.</p>
                </div>
                <Link href="/dashboard/documents/new" className="btn btn-primary text-sm">Upload and secure</Link>
              </div>
              <div className="mt-4 grid gap-3 lg:grid-cols-3">
                {workflowSteps.map((item) => (
                  <Link
                    key={item.step}
                    href={item.href}
                    className="group rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-brand-300 hover:bg-brand-50"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-700 text-sm font-bold text-white">{item.step}</span>
                      <h2 className="text-sm font-semibold text-slate-900">{item.title}</h2>
                    </div>
                    <p className="mt-3 min-h-12 text-sm leading-6 text-slate-600">{item.text}</p>
                    <p className="mt-3 text-sm font-semibold text-brand-700">{item.cta} -&gt;</p>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {!loading && (
            <div className="mt-5">
              <p className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-400">Common work</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Link href="/dashboard/documents" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 transition-all hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700">
                  All Documents
                </Link>
                {canIssue && (
                  <Link href="/dashboard/documents/new" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 transition-all hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700">
                    Register Document
                  </Link>
                )}
                {canIssue && (
                  <Link href="/dashboard/documents/bulk" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 transition-all hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700">
                    Bulk Import Documents
                  </Link>
                )}
                {isAdmin && (
                  <Link href="/dashboard/documents/pending" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 transition-all hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700">
                    Pending Approvals{stats && stats.pending_approval > 0 && <span className="ml-1.5 rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">{stats.pending_approval}</span>}
                  </Link>
                )}
                <Link href="/dashboard/students" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 transition-all hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700">
                  Holder Registry
                </Link>
                <Link href="/dashboard/audit-logs" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 transition-all hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700">
                  Audit Logs
                </Link>
                {isAdmin && (
                  <Link href="/dashboard/settings" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 transition-all hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700">
                    Settings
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
        </section>

        {loading && (
          <div className="card">
            <PageHeader title="Recent Documents" subtitle="Latest records registered by your institution." />
            <div className="mt-4"><TableSkeleton rows={4} /></div>
          </div>
        )}

        {!loading && (
          <div className="card">
            <PageHeader title="Recent Documents" subtitle="Latest credentials registered by your institution." />
            {recentDocuments.length === 0 ? (
              <EmptyState
                title="No documents registered yet"
                message="Start by registering the first trusted credential record for your institution."
                actionLabel={canIssue ? "Register Document" : "View Documents"}
                actionHref={canIssue ? "/dashboard/documents/new" : "/dashboard/documents"}
              />
            ) : (
              <>
                {/* ── Mobile cards (< sm) ── */}
                <div className="mt-4 space-y-3 sm:hidden">
                  {recentDocuments.map((item) => (
                    <div key={item.id} className="mobile-card">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-[11px] text-slate-500 break-all">{item.public_document_id}</p>
                          <p className="mt-1 text-sm font-semibold text-slate-900">{item.holder_name}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{item.document_type}{item.grade_class ? ` · ${item.grade_class}` : ""}</p>
                        </div>
                        <StatusBadge status={
                          item.status === "active" ? "VALID" :
                          item.status === "pending_approval" ? "PENDING_APPROVAL" :
                          item.status === "disputed" ? "DISPUTED" :
                          item.status === "expired" ? "EXPIRED" : "REVOKED"
                        } />
                      </div>
                    </div>
                  ))}
                </div>

                {/* ── Desktop table (sm+) ── */}
                <div className="mt-4 hidden overflow-x-auto sm:block">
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
                          <td className="py-3 pr-4 text-slate-800">{item.grade_class ?? <span className="text-slate-400">-</span>}</td>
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
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
