"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  FileText,
  UploadCloud,
  Users,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ArrowRight,
  FolderPlus,
} from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { StatCardSkeleton, TableSkeleton } from "@/components/Skeleton";
import StatusBadge from "@/components/StatusBadge";
import ActivityOverview from "@/components/dashboard/ActivityOverview";
import OnboardingChecklist from "@/components/dashboard/OnboardingChecklist";
import HolderAccessNotice from "@/components/dashboard/HolderAccessNotice";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { canRegisterDocuments, getEffectiveRole } from "@/lib/services/auth";
import { listDocumentPage, type DocumentListItem } from "@/lib/services/documents";
import { apiFetchWithAuth } from "@/lib/api";

type DocStats = {
  total: number;
  active: number;
  revoked: number;
  disputed: number;
  pending_approval: number;
  expired: number;
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

type QuickLink = {
  href: string;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
};

export default function DashboardPage() {
  const { user: currentUser } = useDashboardAuth();
  const [stats, setStats] = useState<DocStats | null>(null);
  const [recentDocuments, setRecentDocuments] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    async function loadDashboard() {
      setLoading(true);
      setLoadError(null);
      try {
        const [statsRes, docsPage] = await Promise.all([
          apiFetchWithAuth<ApiEnvelope<DocStats>>("/documents/stats"),
          listDocumentPage({ limit: 5, offset: 0 }),
        ]);
        if (statsRes.success) setStats(statsRes.data);
        setRecentDocuments(docsPage.items);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to load dashboard data.";
        setLoadError(message);
      } finally {
        setLoading(false);
      }
    }
    void loadDashboard();
  }, [currentUser.id, reloadKey]);

  const effectiveRole = getEffectiveRole(currentUser);
  const isAuditor = effectiveRole === "auditor";
  const isAdmin = effectiveRole === "institution_admin";
  const canIssue = canRegisterDocuments(effectiveRole);

  const quickLinks: QuickLink[] = [
    {
      href: "/dashboard/documents",
      label: "All documents",
      description: "Browse and manage registered credentials.",
      icon: FileText,
    },
    ...(canIssue
      ? [
          {
            href: "/dashboard/documents/bulk",
            label: "Bulk Import",
            description: "Add records from a CSV file.",
            icon: FolderPlus,
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            href: "/dashboard/documents/pending",
            label: "Review pending",
            description: "Review records submitted by registrars.",
            icon: Clock,
            badge: stats?.pending_approval ?? 0,
          },
        ]
      : []),
    {
      href: "/dashboard/students",
      label: "People records",
      description: "Manage people linked to credentials.",
      icon: Users,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-9 lg:px-8">
      <div className="space-y-7">
        <section className="flex flex-col gap-5 border-b border-slate-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-700">Overview</p>
            <h1 className="mt-1 font-sans text-3xl font-semibold tracking-tight text-slate-950">Your workspace</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Manage credentials, review activity, and keep your institution&apos;s records up to date.
            </p>
          </div>
          {canIssue && (
            <Link href="/dashboard/documents/new" className="btn btn-primary min-h-11 shrink-0 gap-2 rounded-lg px-5 shadow-sm">
              <UploadCloud className="h-4 w-4" aria-hidden="true" />
              Register a document
            </Link>
          )}
        </section>

        <HolderAccessNotice />

        {isAdmin && currentUser.institution_id && stats && (
          <OnboardingChecklist
            institutionId={currentUser.institution_id}
            documentCount={stats.total}
          />
        )}

        {!isAdmin && !isAuditor && stats && stats.total === 0 && (
          <div className="rounded-lg border border-brand-200 bg-brand-50/70 p-5">
            <h2 className="text-sm font-semibold text-brand-950">Your workspace is ready</h2>
            <p className="mt-1 max-w-xl text-sm leading-5 text-brand-800">
              There are no records yet. Use Register a document to add the first credential for review.
            </p>
          </div>
        )}

        {!loading && isAuditor && (
          <div className="alert alert-info">
            You have read-only access. You can view all documents and audit logs but cannot register or revoke.
          </div>
        )}

        {loadError && !stats && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold">Workspace data could not be loaded.</p>
                <p className="mt-1">{loadError}</p>
              </div>
              <button type="button" className="btn btn-outline shrink-0" onClick={() => setReloadKey((key) => key + 1)}>
                Try again
              </button>
            </div>
          </div>
        )}

        <h2 className="font-sans text-lg font-semibold text-slate-900">Document overview</h2>
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 stagger-children">
            <StatCardSkeleton /><StatCardSkeleton /><StatCardSkeleton /><StatCardSkeleton />
          </div>
        ) : stats ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 stagger-children">
            {/* Total */}
            <div className="stat-card animate-slide-up">
              <div className="absolute inset-x-0 top-0 h-0.5 rounded-t-lg bg-brand-400" />
              <div className="flex items-start justify-between">
                <p className="text-sm font-medium text-slate-600">Total documents</p>
                <FileText className="h-4 w-4 text-brand-300" aria-hidden="true" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">{stats.total}</p>
              <p className="mt-1 text-xs text-slate-500">All time</p>
            </div>

            {/* Active */}
            <div className="stat-card animate-slide-up">
              <div className="absolute inset-x-0 top-0 h-0.5 rounded-t-lg bg-emerald-400" />
              <div className="flex items-start justify-between">
                <p className="text-sm font-medium text-slate-600">Active</p>
                <CheckCircle2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
              </div>
              <p className="mt-3 text-3xl font-bold text-emerald-700 tabular-nums">{stats.active}</p>
              <p className="mt-1 text-xs text-slate-500">Publicly verifiable</p>
            </div>

            {/* Pending */}
            <div className="stat-card animate-slide-up">
              <div className={`absolute inset-x-0 top-0 h-0.5 rounded-t-lg ${stats.pending_approval > 0 ? "bg-blue-400" : "bg-slate-200"}`} />
              <div className="flex items-start justify-between">
                <p className="text-sm font-medium text-slate-600">Pending approval</p>
                <Clock className={`h-4 w-4 ${stats.pending_approval > 0 ? "text-blue-400" : "text-slate-300"}`} aria-hidden="true" />
              </div>
              <p className={`mt-3 text-3xl font-bold tabular-nums ${stats.pending_approval > 0 ? "text-blue-700" : "text-slate-400"}`}>
                {stats.pending_approval}
              </p>
              {stats.pending_approval > 0 && isAdmin ? (
                <Link href="/dashboard/documents/pending" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 transition-colors">
                  Review now <ArrowRight className="h-3 w-3" />
                </Link>
              ) : (
                <p className="mt-1 text-xs text-slate-500">Awaiting review</p>
              )}
            </div>

            {/* Revoked */}
            <div className="stat-card animate-slide-up">
              <div className={`absolute inset-x-0 top-0 h-0.5 rounded-t-lg ${stats.revoked > 0 ? "bg-red-400" : "bg-slate-200"}`} />
              <div className="flex items-start justify-between">
                <p className="text-sm font-medium text-slate-600">Revoked</p>
                <ShieldAlert className={`h-4 w-4 ${stats.revoked > 0 ? "text-red-300" : "text-slate-300"}`} aria-hidden="true" />
              </div>
              <p className={`mt-3 text-3xl font-bold tabular-nums ${stats.revoked > 0 ? "text-red-600" : "text-slate-400"}`}>
                {stats.revoked}
              </p>
              {stats.disputed > 0 ? (
                <p className="mt-1 text-xs font-medium text-orange-600">{stats.disputed} disputed</p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">Revoked credentials</p>
              )}
            </div>
          </div>
        ) : null}

        {!loading && !loadError && <ActivityOverview />}

        {!loading && (
          <div>
            <h2 className="mb-3 text-sm font-semibold text-slate-700">Common tasks</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {quickLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="group relative flex min-h-24 items-center gap-4 rounded-lg border border-slate-200 bg-white p-4 transition-all duration-150 hover:border-brand-300 hover:bg-brand-50/40 hover:shadow-sm hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 transition-colors group-hover:bg-brand-100 group-hover:text-brand-700">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900 transition-colors group-hover:text-brand-800">
                          {item.label}
                        </p>
                        {item.badge != null && item.badge > 0 && (
                          <span className="inline-flex items-center rounded-full bg-blue-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{item.description}</p>
                    </div>
                    <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-500" aria-hidden="true" />
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {loading ? (
          <div className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
            <div>
              <h2 className="font-sans text-lg font-semibold text-slate-900">Recent documents</h2>
              <p className="mt-1 text-sm text-slate-500">The latest credentials registered by your institution.</p>
            </div>
            <div className="mt-4"><TableSkeleton rows={4} /></div>
          </div>
        ) : loadError ? null : (
          <div className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-sans text-lg font-semibold text-slate-900">Recent documents</h2>
                <p className="mt-1 text-sm text-slate-500">The latest credentials registered by your institution.</p>
              </div>
              <Link
                href="/dashboard/documents"
                className="tap shrink-0 text-xs font-semibold text-brand-700 hover:text-brand-900 transition-colors"
              >
                View all →
              </Link>
            </div>

            {recentDocuments.length === 0 ? (
              <EmptyState
                title="No documents registered yet"
                message="Start by registering the first trusted credential record for your institution."
                actionLabel={canIssue ? "Register Document" : "View Documents"}
                actionHref={canIssue ? "/dashboard/documents/new" : "/dashboard/documents"}
              />
            ) : (
              <>
                {/* Mobile cards */}
                <div className="mt-4 space-y-3 sm:hidden">
                  {recentDocuments.map((item) => (
                    <div key={item.id} className="mobile-card">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-[11px] text-slate-500 break-all">{item.public_document_id}</p>
                          <p className="mt-1 text-sm font-semibold text-slate-900">{item.holder_name}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {item.document_type}{item.grade_class ? ` · ${item.grade_class}` : ""}
                          </p>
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

                {/* Desktop table */}
                <div className="mt-4 hidden overflow-x-auto sm:block">
                  <table className="table-stack">
                    <thead>
                      <tr>
                        <th>Document ID</th>
                        <th>Holder</th>
                        <th>Type</th>
                        <th>Grade</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentDocuments.map((item) => (
                        <tr key={item.id}>
                          <td data-label="Document ID" className="font-mono text-xs">{item.public_document_id}</td>
                          <td data-label="Holder">{item.holder_name}</td>
                          <td data-label="Type">{item.document_type}</td>
                          <td data-label="Grade">{item.grade_class ?? <span className="text-slate-400">—</span>}</td>
                          <td data-label="Status">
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
