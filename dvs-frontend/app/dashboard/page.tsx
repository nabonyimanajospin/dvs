"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  FileText,
  UploadCloud,
  Users,
  ClipboardList,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ArrowRight,
  FolderPlus,
  Settings,
  BarChart2,
} from "lucide-react";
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

type QuickLink = {
  href: string;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  highlight?: boolean;
};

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

  const quickLinks: QuickLink[] = [
    {
      href: "/dashboard/documents",
      label: "All Documents",
      description: "Browse and manage every credential your institution has registered.",
      icon: FileText,
    },
    ...(canIssue
      ? [
          {
            href: "/dashboard/documents/new",
            label: "Register Document",
            description: "Upload a PDF and issue a new tamper-evident credential.",
            icon: UploadCloud,
            highlight: true,
          },
          {
            href: "/dashboard/documents/bulk",
            label: "Bulk Import",
            description: "Register many credentials at once from a CSV file.",
            icon: FolderPlus,
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            href: "/dashboard/documents/pending",
            label: "Pending Approvals",
            description: "Review and approve documents submitted by registrars.",
            icon: Clock,
            badge: stats?.pending_approval ?? 0,
            highlight: (stats?.pending_approval ?? 0) > 0,
          },
        ]
      : []),
    {
      href: "/dashboard/students",
      label: "Holder Registry",
      description: "Manage students and participants linked to credentials.",
      icon: Users,
    },
    {
      href: "/dashboard/verifications",
      label: "Verification Analytics",
      description: "See who is verifying your institution's documents.",
      icon: BarChart2,
    },
    {
      href: "/dashboard/audit-logs",
      label: "Audit Logs",
      description: "Full tamper-evident log of every action in your workspace.",
      icon: ClipboardList,
    },
    ...(isAdmin
      ? [
          {
            href: "/dashboard/settings",
            label: "Settings",
            description: "Configure institution profile, logo, and capabilities.",
            icon: Settings,
          },
        ]
      : []),
  ];

  return (
    <div className="container-page">
      <div className="mx-auto max-w-6xl space-y-6">

        {/* ── Back link ── */}
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-400 transition-colors hover:text-brand-700"
        >
          <ArrowRight className="h-3.5 w-3.5 rotate-180" aria-hidden="true" />
          Back to Public Site
        </Link>

        {/* ── Header ── */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <PageHeader
            title="Institution Workspace"
            subtitle="Issue, manage, and track tamper-evident credentials — all in one place."
            action={
              canIssue ? (
                <Link href="/dashboard/documents/new" className="btn btn-primary gap-2">
                  <UploadCloud className="h-4 w-4" aria-hidden="true" />
                  Upload document
                </Link>
              ) : undefined
            }
          />

          {/* Onboarding checklist for new admins */}
          {isAdmin && currentUser.institution_id && stats && (
            <div className="mt-4">
              <OnboardingChecklist
                institutionId={currentUser.institution_id}
                documentCount={stats.total}
              />
            </div>
          )}

          {/* Registrar welcome when no docs yet */}
          {!isAdmin && !isAuditor && stats && stats.total === 0 && (
            <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50/70 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-bold text-brand-900">Welcome to your Registrar Workspace</h3>
                  <p className="mt-1 text-xs text-brand-700 max-w-xl">
                    No documents registered yet. Draft and submit credential records — your institution admin will review and apply digital signatures.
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

          {/* Auditor notice */}
          {!loading && isAuditor && (
            <div className="mt-4 alert alert-info">
              You have read-only access. You can view all documents and audit logs but cannot register or revoke.
            </div>
          )}
        </div>

        {/* ── Stat cards ── */}
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <CardSkeleton /><CardSkeleton /><CardSkeleton /><CardSkeleton />
          </div>
        ) : stats ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="stat-card group border-l-4 border-brand-500 transition-shadow hover:shadow-md">
              <div className="flex items-start justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Total Documents</p>
                <FileText className="h-4 w-4 text-brand-300" aria-hidden="true" />
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 tabular-nums">{stats.total}</p>
              <p className="mt-1 text-xs text-slate-400">all time</p>
            </div>

            <div className="stat-card group border-l-4 border-emerald-500 transition-shadow hover:shadow-md">
              <div className="flex items-start justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Active</p>
                <CheckCircle2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
              </div>
              <p className="mt-3 text-3xl font-bold text-emerald-700 tabular-nums">{stats.active}</p>
              <p className="mt-1 text-xs text-slate-400">publicly verifiable</p>
            </div>

            <div className={`stat-card group border-l-4 transition-shadow hover:shadow-md ${stats.pending_approval > 0 ? "border-blue-500" : "border-slate-200"}`}>
              <div className="flex items-start justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Pending Approval</p>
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
                <p className="mt-1 text-xs text-slate-400">awaiting review</p>
              )}
            </div>

            <div className={`stat-card group border-l-4 transition-shadow hover:shadow-md ${stats.revoked > 0 ? "border-red-400" : "border-slate-200"}`}>
              <div className="flex items-start justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Revoked</p>
                <ShieldAlert className={`h-4 w-4 ${stats.revoked > 0 ? "text-red-300" : "text-slate-300"}`} aria-hidden="true" />
              </div>
              <p className={`mt-3 text-3xl font-bold tabular-nums ${stats.revoked > 0 ? "text-red-600" : "text-slate-400"}`}>
                {stats.revoked}
              </p>
              {stats.disputed > 0 ? (
                <p className="mt-1 text-xs font-medium text-orange-600">{stats.disputed} disputed</p>
              ) : (
                <p className="mt-1 text-xs text-slate-400">revoked credentials</p>
              )}
            </div>
          </div>
        ) : null}

        {/* ── Quick links grid ── */}
        {!loading && (
          <div>
            <p className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-400">Quick access</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {quickLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`group relative flex items-start gap-4 rounded-xl border p-4 transition-all duration-150 hover:shadow-md ${
                      item.highlight
                        ? "border-brand-200 bg-brand-50/60 hover:border-brand-400 hover:bg-brand-50"
                        : "border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50/80"
                    }`}
                  >
                    <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                      item.highlight ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-500 group-hover:bg-brand-100 group-hover:text-brand-700"
                    } transition-colors`}>
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className={`text-sm font-semibold ${item.highlight ? "text-brand-900" : "text-slate-800 group-hover:text-brand-800"} transition-colors`}>
                          {item.label}
                        </p>
                        {item.badge != null && item.badge > 0 && (
                          <span className="inline-flex items-center rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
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

        {/* ── Recent documents ── */}
        {loading ? (
          <div className="card">
            <PageHeader title="Recent Documents" subtitle="Latest records registered by your institution." />
            <div className="mt-4"><TableSkeleton rows={4} /></div>
          </div>
        ) : (
          <div className="card">
            <div className="flex items-center justify-between gap-4">
              <PageHeader
                title="Recent Documents"
                subtitle="Latest credentials registered by your institution."
              />
              <Link
                href="/dashboard/documents"
                className="shrink-0 text-xs font-semibold text-brand-700 hover:text-brand-900 transition-colors"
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
                  <table>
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
                          <td className="font-mono text-xs">{item.public_document_id}</td>
                          <td>{item.holder_name}</td>
                          <td>{item.document_type}</td>
                          <td>{item.grade_class ?? <span className="text-slate-400">—</span>}</td>
                          <td>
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
