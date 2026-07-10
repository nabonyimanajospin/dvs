"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import { CardSkeleton, TableSkeleton } from "@/components/Skeleton";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { isSuperAdmin, resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import ConfirmDialog from "@/components/ConfirmDialog";
import {
  approveInstitution,
  createInstitutionUser,
  deleteInstitution,
  listAuditLogs,
  listApprovedInstitutions,
  listPendingInstitutions,
  listSuspendedInstitutions,
  rejectInstitution,
  suspendInstitution,
  reactivateInstitution,
  type AuditLogRecord,
  type AuditLogPage,
  type InstitutionRecord,
} from "@/lib/services/admin";
import { apiFetchWithAuth } from "@/lib/api";
import { showToast } from "@/lib/toast";

type Stats = {
  institutions: { total: number; pending: number; approved: number; suspended: number };
  documents: { total: number; active: number; revoked: number; disputed: number; pending_approval: number };
  verifications: { total: number; verified: number; not_found: number };
  recent_verifications: { document_id: string; outcome: string; ip: string; checked_at: string }[];
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };
type Tab = "overview" | "pending" | "approved" | "suspended" | "audit" | "users" | "manage_users" | "disputes";
type InlineAction = {
  type: "suspend" | "reactivate" | "delete" | "reject";
  institutionId: string;
  institutionName: string;
} | null;

function ThreeDotsMenu({ institutionId }: { institutionId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
        title="More options"
        aria-label="More options"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
          <circle cx="8" cy="3" r="1.4" />
          <circle cx="8" cy="8" r="1.4" />
          <circle cx="8" cy="13" r="1.4" />
        </svg>
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-52 rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="px-3 py-2 border-b border-slate-100">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">Subscription</p>
          </div>
          <div className="px-3 py-3">
            <p className="text-xs text-slate-500 italic">Billing &amp; subscription management — coming soon.</p>
          </div>
        </div>
      )}
    </div>
  );
}

const INSTITUTION_ROLES = [
  { value: "institution_admin", label: "Institution Admin" },
  { value: "registrar", label: "Registrar" },
  { value: "auditor", label: "Auditor" },
] as const;

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "suspended", label: "Suspended" },
  { id: "disputes", label: "Disputes" },
  { id: "audit", label: "Audit Logs" },
  { id: "manage_users", label: "All Users" },
  { id: "users", label: "Create User" },
];

function AdminPageContent() {
  const searchParams = useSearchParams();
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>((searchParams.get("tab") as Tab) ?? "overview");
  const [pendingInstitutions, setPendingInstitutions] = useState<InstitutionRecord[]>([]);
  const [approvedInstitutions, setApprovedInstitutions] = useState<InstitutionRecord[]>([]);
  const [suspendedInstitutions, setSuspendedInstitutions] = useState<InstitutionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditOffset, setAuditOffset] = useState(0);
  const AUDIT_LIMIT = 50;
  const [inlineAction, setInlineAction] = useState<InlineAction>(null);
  const [chainStatus, setChainStatus] = useState<{ status: string; checked: number; message: string } | null>(null);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [exportingAudit, setExportingAudit] = useState(false);
  const [allUsers, setAllUsers] = useState<{ id: string; email: string; role: string; institution_name: string | null; is_active: boolean; created_at: string }[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
  type DisputeItem = { public_document_id: string; holder_name: string; document_type: string; institution_name: string; institution_id: string; revoke_reason: string | null; created_at: string; last_modified_at: string | null };
  const [disputes, setDisputes] = useState<DisputeItem[]>([]);
  const [disputesTotal, setDisputesTotal] = useState(0);
  const [disputesOffset, setDisputesOffset] = useState(0);
  const DISPUTES_LIMIT = 50;
  const [disputesLoading, setDisputesLoading] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [creatingUser, setCreatingUser] = useState(false);
  const [selectedInstitutionId, setSelectedInstitutionId] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<(typeof INSTITUTION_ROLES)[number]["value"]>("institution_admin");

  async function loadAdminData() {
    setLoading(true);
    const user = await resolveCurrentUser();
    if (!user) {
      setFatalError("Please login to access the admin console.");
      setLoading(false);
      return;
    }
    setCurrentUser(user);
    if (!isSuperAdmin(user.role)) {
      setFatalError("Admin access is restricted to super administrators.");
      setLoading(false);
      return;
    }
    try {
      const [pending, approved, suspended, statsRes, logsPage] = await Promise.all([
        listPendingInstitutions(),
        listApprovedInstitutions(),
        listSuspendedInstitutions(),
        apiFetchWithAuth<ApiEnvelope<Stats>>("/admin/stats"),
        listAuditLogs(AUDIT_LIMIT, auditOffset),
      ]);
      setPendingInstitutions(pending);
      setApprovedInstitutions(approved);
      setSuspendedInstitutions(suspended);
      setAuditLogs(logsPage.items);
      setAuditTotal(logsPage.total);
      if (statsRes.success) setStats(statsRes.data);
      if (!selectedInstitutionId && approved.length > 0) setSelectedInstitutionId(approved[0].id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load admin data.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadAdminData(); }, []);

  // Auto-load users and disputes when their tabs become active
  useEffect(() => {
    if (activeTab === "manage_users" && allUsers.length === 0) {
      void loadAllUsers();
    }
    if (activeTab === "disputes") {
      void loadDisputes();
    }
  }, [activeTab]);

  async function handleVerifyChain() {
    setVerifyingChain(true);
    setChainStatus(null);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string; checked: number; message: string }>>("/admin/audit-logs/verify-chain");
      if (res.success) setChainStatus(res.data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Chain verification failed.", "error");
    } finally {
      setVerifyingChain(false);
    }
  }

  async function handleExportAudit() {
    setExportingAudit(true);
    try {
      const { API_BASE } = await import("@/lib/api");
      const res = await fetch(`${API_BASE}/admin/audit-logs/export`, { credentials: "include", cache: "no-store" });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "dvs_audit_logs.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Export failed.", "error");
    } finally {
      setExportingAudit(false);
    }
  }

  async function loadAllUsers() {
    setUsersLoading(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ id: string; email: string; role: string; institution_name: string | null; is_active: boolean; created_at: string }[]>>("/admin/users");
      if (res.success) setAllUsers(res.data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load users.", "error");
    } finally {
      setUsersLoading(false);
    }
  }

  async function loadDisputes(offset = disputesOffset) {
    setDisputesLoading(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ total: number; limit: number; offset: number; items: DisputeItem[] }>>(`/admin/disputes?limit=${DISPUTES_LIMIT}&offset=${offset}`);
      if (res.success) {
        setDisputes(res.data.items);
        setDisputesTotal(res.data.total);
        setDisputesOffset(offset);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load disputes.", "error");
    } finally {
      setDisputesLoading(false);
    }
  }

  async function handleResolveDispute(publicDocumentId: string) {
    setResolvingId(publicDocumentId);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/disputes/${encodeURIComponent(publicDocumentId)}/resolve`, { method: "POST" });
      if (res.success) {
        showToast("Dispute resolved. Document is active again.", "success");
        await loadDisputes(disputesOffset);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to resolve.", "error");
    } finally {
      setResolvingId(null);
    }
  }

  async function handleToggleUser(userId: string, currentlyActive: boolean) {
    setTogglingUserId(userId);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/users/${userId}/toggle`, { method: "POST" });
      if (res.success) {
        showToast(currentlyActive ? "User disabled." : "User enabled.", "success");
        await loadAllUsers();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to toggle user.", "error");
    } finally {
      setTogglingUserId(null);
    }
  }

  async function handleApprove(institutionId: string) {
    try {
      await approveInstitution(institutionId);
      showToast("Institution approved successfully.", "success");
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to approve.", "error");
    }
  }

  async function handleConfirmAction() {
    if (!inlineAction) return;
    try {
      if (inlineAction.type === "suspend") {
        await suspendInstitution(inlineAction.institutionId);
        showToast("Institution suspended.", "success");
      } else if (inlineAction.type === "reject") {
        await rejectInstitution(inlineAction.institutionId);
        showToast("Institution rejected and removed.", "success");
      } else if (inlineAction.type === "reactivate") {
        await reactivateInstitution(inlineAction.institutionId);
        showToast("Institution reactivated.", "success");
      } else if (inlineAction.type === "delete") {
        await deleteInstitution(inlineAction.institutionId);
        showToast("Institution deleted permanently.", "success");
      }
      setInlineAction(null);
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Action failed.", "error");
    }
  }

  async function handleCreateUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreatingUser(true);
    if (newUserPassword.length < 8) {
      showToast("Password must be at least 8 characters.", "error");
      setCreatingUser(false);
      return;
    }
    try {
      const result = await createInstitutionUser({
        institution_id: selectedInstitutionId,
        email: newUserEmail,
        password: newUserPassword,
        role: newUserRole,
      });
      showToast(`User created: ${result.email} (${result.role}). Share the temporary password securely.`, "success");
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserRole("institution_admin");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to create user.", "error");
    } finally {
      setCreatingUser(false);
    }
  }

  if (fatalError) return (
    <div className="container-page">
      <div className="card mx-auto max-w-md text-center">
        <p className="text-red-700 text-sm">{fatalError}</p>
        <Link href="/dvs-admin" className="btn btn-outline mt-4">Back to Login</Link>
      </div>
    </div>
  );

  return (
    <div className="container-page">
      <div className="mx-auto max-w-6xl space-y-4">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-brand-700 transition-colors">
          <span>←</span> Back to Public Site
        </Link>

        {/* Header */}
        <div className="card">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Admin Console</h1>
              <p className="mt-1 text-sm text-slate-500">Manage institutions, users, and platform activity.</p>
            </div>
            {currentUser && (
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium uppercase tracking-wide text-slate-600">
                  {currentUser.role.replace("_", " ")}
                </span>
                <Link href="/verify" className="text-sm text-brand-700 underline">Public Verify</Link>
              </div>
            )}
          </div>

          {/* Tab navigation */}
          <div className="mt-5 flex flex-wrap gap-1 border-b border-slate-200">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2 text-sm font-medium transition-colors rounded-t-lg border-b-2 -mb-px ${
                  activeTab === tab.id
                    ? "border-brand-600 text-brand-700 bg-brand-50"
                    : "border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50"
                }`}
              >
                {tab.label}
                {tab.id === "pending" && pendingInstitutions.length > 0 && (
                  <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-700">
                    {pendingInstitutions.length}
                  </span>
                )}
                {tab.id === "disputes" && disputesTotal > 0 && (
                  <span className="ml-2 rounded-full bg-orange-100 px-1.5 py-0.5 text-xs font-semibold text-orange-700">
                    {disputesTotal}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {loading && (
          <div className="grid gap-4 sm:grid-cols-3">
            <CardSkeleton /><CardSkeleton /><CardSkeleton />
          </div>
        )}

        {!loading && (
          <>
            {/* OVERVIEW TAB */}
            {activeTab === "overview" && (
              <div className="space-y-6">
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
            )}

            {/* PENDING TAB */}
            {activeTab === "pending" && (
              <div className="card">
                <PageHeader title="Pending Institutions" subtitle="Institutions waiting for your approval." />
                {pendingInstitutions.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">No pending institutions right now.</p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="min-w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-3 pr-4 font-medium">Institution</th>
                          <th className="py-3 pr-4 font-medium">Email</th>
                          <th className="py-3 pr-4 font-medium">Created</th>
                          <th className="py-3 pr-4 font-medium">Action</th>
                          <th className="py-3 font-medium"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingInstitutions.map((item) => (
                          <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                            <td className="py-3 pr-4">
                              <Link href={`/admin/institutions/${item.id}?from=pending`} className="font-medium text-brand-700 underline hover:text-brand-900">{item.name}</Link>
                              <div className="font-mono text-xs text-slate-400">{item.code}</div>
                            </td>
                            <td className="py-3 pr-4 text-slate-700">{item.official_email}</td>
                            <td className="py-3 pr-4 text-slate-500">{new Date(item.created_at).toLocaleDateString()}</td>
                            <td className="py-3 pr-4">
                              <div className="flex gap-2">
                                <button className="btn btn-primary text-sm" type="button" onClick={() => void handleApprove(item.id)}>
                                  Approve
                                </button>
                                <button className="btn btn-outline text-sm" type="button" onClick={() => setInlineAction({ type: "reject", institutionId: item.id, institutionName: item.name })}>
                                  Reject
                                </button>
                              </div>
                            </td>
                            <td className="py-3"><ThreeDotsMenu institutionId={item.id} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* APPROVED TAB */}
            {activeTab === "approved" && (
              <div className="card">
                <PageHeader title="Approved Institutions" subtitle="Institutions currently trusted to issue verified documents." />
                {approvedInstitutions.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">No approved institutions yet.</p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="min-w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-3 pr-4 font-medium">Institution</th>
                          <th className="py-3 pr-4 font-medium">Email</th>
                          <th className="py-3 pr-4 font-medium">Status</th>
                          <th className="py-3 pr-4 font-medium">Action</th>
                          <th className="py-3 font-medium"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {approvedInstitutions.map((item) => (
                          <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                            <td className="py-3 pr-4">
                              <Link href={`/admin/institutions/${item.id}?from=approved`} className="font-medium text-brand-700 underline hover:text-brand-900">{item.name}</Link>
                              <div className="font-mono text-xs text-slate-400">{item.code}</div>
                            </td>
                            <td className="py-3 pr-4 text-slate-700">{item.official_email}</td>
                            <td className="py-3 pr-4"><StatusBadge status="VALID" /></td>
                            <td className="py-3 pr-4">
                              <div className="flex gap-2">
                                <Link href={`/admin/institutions/${item.id}?from=approved`} className="btn btn-outline text-sm">View</Link>
                                <button className="btn btn-outline text-sm" type="button" onClick={() => setInlineAction({ type: "suspend", institutionId: item.id, institutionName: item.name })}>
                                  Suspend
                                </button>
                              </div>
                            </td>
                            <td className="py-3"><ThreeDotsMenu institutionId={item.id} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* SUSPENDED TAB */}
            {activeTab === "suspended" && (
              <div className="card">
                <PageHeader title="Suspended Institutions" subtitle="Suspended institutions. Reactivate or permanently delete them." />
                {suspendedInstitutions.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">No suspended institutions.</p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="min-w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-3 pr-4 font-medium">Institution</th>
                          <th className="py-3 pr-4 font-medium">Email</th>
                          <th className="py-3 pr-4 font-medium">Action</th>
                          <th className="py-3 font-medium"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {suspendedInstitutions.map((item) => (
                          <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                            <td className="py-3 pr-4">
                              <Link href={`/admin/institutions/${item.id}?from=suspended`} className="font-medium text-brand-700 underline hover:text-brand-900">{item.name}</Link>
                              <div className="font-mono text-xs text-slate-400">{item.code}</div>
                            </td>
                            <td className="py-3 pr-4 text-slate-700">{item.official_email}</td>
                            <td className="py-3 pr-4">
                              <div className="flex gap-2">
                                <button className="btn btn-primary text-sm" type="button" onClick={() => setInlineAction({ type: "reactivate", institutionId: item.id, institutionName: item.name })}>
                                  Reactivate
                                </button>
                                <button className="btn btn-outline border-red-300 text-sm text-red-600 hover:bg-red-50" type="button" onClick={() => setInlineAction({ type: "delete", institutionId: item.id, institutionName: item.name })}>
                                  Delete
                                </button>
                              </div>
                            </td>
                            <td className="py-3"><ThreeDotsMenu institutionId={item.id} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* AUDIT LOGS TAB */}
            {activeTab === "audit" && (
              <div className="card">
                <PageHeader title="Audit Logs" subtitle="All administrative and document actions recorded by the platform." />
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="btn btn-outline text-sm"
                    onClick={() => void handleVerifyChain()}
                    disabled={verifyingChain}
                  >
                    {verifyingChain ? "Verifying..." : "🔗 Verify Audit Chain"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline text-sm"
                    onClick={() => void handleExportAudit()}
                    disabled={exportingAudit}
                  >
                    {exportingAudit ? "Exporting..." : "⬇ Export CSV"}
                  </button>
                </div>
                {chainStatus && (
                  <div className={`mt-3 rounded-xl border p-3 text-sm font-medium ${
                    chainStatus.status === "ok"
                      ? "border-green-200 bg-green-50 text-green-800"
                      : "border-red-200 bg-red-50 text-red-800"
                  }`}>
                    {chainStatus.status === "ok" ? "✅" : "❌"} {chainStatus.message} ({chainStatus.checked} entries checked)
                  </div>
                )}
                {auditLogs.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">No audit log entries yet.</p>
                ) : (
                  <>
                    <div className="mt-4 overflow-x-auto">
                      <table className="min-w-full text-left text-sm">
                        <thead className="border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-3 pr-4 font-medium">Time</th>
                            <th className="py-3 pr-4 font-medium">Action</th>
                            <th className="py-3 pr-4 font-medium">Actor</th>
                            <th className="py-3 pr-4 font-medium">Target</th>
                            <th className="py-3 pr-4 font-medium">Hash</th>
                          </tr>
                        </thead>
                        <tbody>
                          {auditLogs.map((log) => (
                            <tr key={log.id} className="border-b border-slate-100 last:border-b-0">
                              <td className="py-3 pr-4 text-slate-600 whitespace-nowrap">{new Date(log.created_at).toLocaleString()}</td>
                              <td className="py-3 pr-4">
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">{log.action}</span>
                              </td>
                              <td className="py-3 pr-4 text-slate-700">{log.actor_role || "system"}</td>
                              <td className="py-3 pr-4 text-slate-700">
                                <div>{log.target_type}</div>
                                {log.target_id && <div className="font-mono text-xs text-slate-400">{log.target_id}</div>}
                              </td>
                              <td className="py-3 pr-4 font-mono text-xs text-slate-400">
                                {log.chain_hash ? `${log.chain_hash.slice(0, 12)}...` : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
                      <span>{auditTotal} total entries</span>
                      <div className="flex gap-2">
                        <button className="btn btn-outline text-xs" disabled={auditOffset === 0} onClick={() => { setAuditOffset(Math.max(0, auditOffset - AUDIT_LIMIT)); void loadAdminData(); }}>← Previous</button>
                        <button className="btn btn-outline text-xs" disabled={auditOffset + AUDIT_LIMIT >= auditTotal} onClick={() => { setAuditOffset(auditOffset + AUDIT_LIMIT); void loadAdminData(); }}>Next →</button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* DISPUTES TAB */}
            {activeTab === "disputes" && (
              <div className="card">
                <PageHeader title="Disputed Documents" subtitle="Documents that have been flagged as disputed by employers or verifiers." />
                {disputesLoading && <div className="mt-4"><TableSkeleton rows={3} /></div>}
                {!disputesLoading && disputes.length === 0 && (
                  <p className="mt-4 text-sm text-slate-500">No disputed documents on the platform.</p>
                )}
                {!disputesLoading && disputes.length > 0 && (
                  <>
                    <div className="mt-4 overflow-x-auto">
                      <table className="min-w-full text-left text-sm">
                        <thead className="border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-3 pr-4 font-medium">Document ID</th>
                            <th className="py-3 pr-4 font-medium">Holder</th>
                            <th className="py-3 pr-4 font-medium">Type</th>
                            <th className="py-3 pr-4 font-medium">Institution</th>
                            <th className="py-3 pr-4 font-medium">Dispute Reason</th>
                            <th className="py-3 pr-4 font-medium">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {disputes.map((d) => (
                            <tr key={d.public_document_id} className="border-b border-slate-100 last:border-b-0">
                              <td className="py-3 pr-4 font-mono text-xs text-slate-700">{d.public_document_id}</td>
                              <td className="py-3 pr-4 text-slate-800">{d.holder_name}</td>
                              <td className="py-3 pr-4 text-slate-600">{d.document_type}</td>
                              <td className="py-3 pr-4">
                                <Link href={`/admin/institutions/${d.institution_id}`} className="text-brand-700 underline text-xs">
                                  {d.institution_name}
                                </Link>
                              </td>
                              <td className="py-3 pr-4 text-slate-500 text-xs max-w-xs truncate">{d.revoke_reason ?? <span className="text-slate-400">—</span>}</td>
                              <td className="py-3 pr-4">
                                <div className="flex gap-2">
                                  <Link href={`/verify/${encodeURIComponent(d.public_document_id)}`} target="_blank" className="btn btn-outline text-xs">Inspect</Link>
                                  <button
                                    type="button"
                                    className="btn btn-primary text-xs"
                                    disabled={resolvingId === d.public_document_id}
                                    onClick={() => void handleResolveDispute(d.public_document_id)}
                                  >
                                    {resolvingId === d.public_document_id ? "..." : "Resolve"}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
                      <span>{disputesTotal} total · showing {disputesOffset + 1}–{Math.min(disputesOffset + DISPUTES_LIMIT, disputesTotal)}</span>
                      <div className="flex gap-2">
                        <button className="btn btn-outline text-xs" disabled={disputesOffset === 0} onClick={() => void loadDisputes(Math.max(0, disputesOffset - DISPUTES_LIMIT))}>← Previous</button>
                        <button className="btn btn-outline text-xs" disabled={disputesOffset + DISPUTES_LIMIT >= disputesTotal} onClick={() => void loadDisputes(disputesOffset + DISPUTES_LIMIT)}>Next →</button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ALL USERS TAB */}
            {activeTab === "manage_users" && (
              <div className="card">
                <PageHeader title="All Platform Users" subtitle="Every user account across all institutions." />
                {usersLoading && <div className="mt-4"><TableSkeleton rows={5} /></div>}
                {!usersLoading && allUsers.length === 0 && (
                  <p className="mt-4 text-sm text-slate-500">No users found.</p>
                )}
                {!usersLoading && allUsers.length > 0 && (
                  <div className="mt-4 overflow-x-auto">
                    <table className="min-w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-3 pr-4 font-medium">Email</th>
                          <th className="py-3 pr-4 font-medium">Role</th>
                          <th className="py-3 pr-4 font-medium">Institution</th>
                          <th className="py-3 pr-4 font-medium">Status</th>
                          <th className="py-3 pr-4 font-medium">Joined</th>
                          <th className="py-3 pr-4 font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {allUsers.map((u) => (
                          <tr key={u.id} className="border-b border-slate-100 last:border-b-0">
                            <td className="py-3 pr-4 text-slate-800">{u.email}</td>
                            <td className="py-3 pr-4">
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                                {u.role.replace("_", " ")}
                              </span>
                            </td>
                            <td className="py-3 pr-4 text-slate-600">{u.institution_name ?? <span className="text-slate-400">—</span>}</td>
                            <td className="py-3 pr-4">
                              <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                                u.is_active ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"
                              }`}>
                                {u.is_active ? "Active" : "Disabled"}
                              </span>
                            </td>
                            <td className="py-3 pr-4 text-slate-500">{new Date(u.created_at).toLocaleDateString()}</td>
                            <td className="py-3 pr-4">
                              {u.role !== "super_admin" && (
                                <button
                                  type="button"
                                  className={`btn text-xs ${
                                    u.is_active
                                      ? "btn-outline border-red-300 text-red-600 hover:bg-red-50"
                                      : "btn-outline border-green-300 text-green-600 hover:bg-green-50"
                                  }`}
                                  disabled={togglingUserId === u.id}
                                  onClick={() => void handleToggleUser(u.id, u.is_active)}
                                >
                                  {togglingUserId === u.id ? "..." : u.is_active ? "Disable" : "Enable"}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* CREATE USER TAB */}
            {activeTab === "users" && (
              <div className="card">
                <PageHeader title="Create Institution User" subtitle="Provision an approved institution account with the right role." />
                <form className="mt-4 space-y-4 max-w-lg" onSubmit={handleCreateUser}>
                  <div>
                    <label className="mb-1 block text-sm font-medium">Institution</label>
                    <select className="input" value={selectedInstitutionId} onChange={(e) => setSelectedInstitutionId(e.target.value)} required>
                      {approvedInstitutions.length === 0 ? (
                        <option value="">No approved institutions available</option>
                      ) : (
                        approvedInstitutions.map((item) => (
                          <option key={item.id} value={item.id}>{item.name} ({item.code})</option>
                        ))
                      )}
                    </select>
                  </div>
                  <TextField label="Official User Email" type="email" value={newUserEmail} onChange={setNewUserEmail} required />
                  <TextField label="Temporary Password" type="password" value={newUserPassword} onChange={setNewUserPassword} required />
                  <p className="-mt-2 text-xs text-slate-400">Minimum 8 characters. Share this with the institution securely.</p>
                  <div>
                    <label className="mb-1 block text-sm font-medium">Role</label>
                    <select className="input" value={newUserRole} onChange={(e) => setNewUserRole(e.target.value as (typeof INSTITUTION_ROLES)[number]["value"])}>
                      {INSTITUTION_ROLES.map((item) => (
                        <option key={item.value} value={item.value}>{item.label}</option>
                      ))}
                    </select>
                  </div>
                  <SubmitButton label="Create Institution User" loadingLabel="Creating user..." isLoading={creatingUser} className="w-full" />
                </form>
              </div>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={!!inlineAction}
        title={
          inlineAction?.type === "suspend" ? "Suspend Institution" :
          inlineAction?.type === "reject" ? "Reject Institution" :
          inlineAction?.type === "reactivate" ? "Reactivate Institution" :
          "Delete Institution"
        }
        message={
          inlineAction?.type === "suspend"
            ? `Suspend "${inlineAction.institutionName}"? Their users will lose access immediately.`
            : inlineAction?.type === "reject"
            ? `Reject "${inlineAction.institutionName}"? This will permanently remove their application and notify them by email.`
            : inlineAction?.type === "reactivate"
            ? `Reactivate "${inlineAction.institutionName}"? They will regain full access.`
            : `Permanently delete "${inlineAction?.institutionName}"? This cannot be undone.`
        }
        confirmLabel={
          inlineAction?.type === "suspend" ? "Suspend" :
          inlineAction?.type === "reject" ? "Reject" :
          inlineAction?.type === "reactivate" ? "Reactivate" :
          "Delete Permanently"
        }
        danger={inlineAction?.type === "delete" || inlineAction?.type === "suspend" || inlineAction?.type === "reject"}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setInlineAction(null)}
      />
    </div>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="container-page"><CardSkeleton /></div>}>
      <AdminPageContent />
    </Suspense>
  );
}
