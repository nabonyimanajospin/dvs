"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import AdminAuditTab from "@/components/admin/AdminAuditTab";
import AdminBillingTab from "@/components/admin/AdminBillingTab";
import AdminCreateUserTab from "@/components/admin/AdminCreateUserTab";
import AdminDisputesTab, { type DisputeItem } from "@/components/admin/AdminDisputesTab";
import AdminInstitutionsTab from "@/components/admin/AdminInstitutionsTab";
import AdminManageUsersTab from "@/components/admin/AdminManageUsersTab";
import AdminOverviewTab, { type AdminStats } from "@/components/admin/AdminOverviewTab";
import AdminSupportTab from "@/components/admin/AdminSupportTab";
import AdminOverflowMenu from "@/components/admin/AdminOverflowMenu";
import ConfirmDialog from "@/components/ConfirmDialog";
import { CardSkeleton } from "@/components/Skeleton";
import { useAdminAuth } from "@/lib/admin-auth";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import {
  approveInstitution,
  createInstitutionUser,
  deleteInstitution,
  fetchSecurityAlerts,
  listApprovedInstitutions,
  listAuditLogs,
  listPendingInstitutions,
  listSuspendedInstitutions,
  reactivateInstitution,
  rejectInstitution,
  suspendInstitution,
  verifyAuditChain,
  type AuditLogRecord,
  type InstitutionRecord,
  type SecurityAlerts,
} from "@/lib/services/admin";
import type { UserRole } from "@/lib/services/auth";
import { showToast } from "@/lib/toast";

type Stats = AdminStats;
type Tab = "overview" | "pending" | "approved" | "suspended" | "audit" | "users" | "manage_users" | "disputes" | "billing" | "support";

const VALID_TABS: Tab[] = [
  "overview", "pending", "approved", "suspended", "disputes", "audit", "manage_users", "users", "billing", "support",
];

type InlineAction = {
  type: "suspend" | "reactivate" | "delete" | "reject";
  institutionId: string;
  institutionName: string;
} | null;

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "suspended", label: "Suspended" },
  { id: "disputes", label: "Disputes" },
  { id: "support", label: "Messages" },
  { id: "audit", label: "Audit Logs" },
  { id: "manage_users", label: "All Users" },
  { id: "users", label: "Create User" },
];

function AdminPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user: currentUser } = useAdminAuth();
  const tabFromUrl = searchParams.get("tab") as Tab | null;
  const initialTab = tabFromUrl && VALID_TABS.includes(tabFromUrl) ? tabFromUrl : "overview";
  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  const [pendingInstitutions, setPendingInstitutions] = useState<InstitutionRecord[]>([]);
  const [approvedInstitutions, setApprovedInstitutions] = useState<InstitutionRecord[]>([]);
  const [suspendedInstitutions, setSuspendedInstitutions] = useState<InstitutionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<Stats | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditOffset, setAuditOffset] = useState(0);
  const AUDIT_LIMIT = 50;
  const [inlineAction, setInlineAction] = useState<InlineAction>(null);
  const [chainStatus, setChainStatus] = useState<{ status: string; checked: number; message: string } | null>(null);
  const [securityAlerts, setSecurityAlerts] = useState<SecurityAlerts | null>(null);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [exportingAudit, setExportingAudit] = useState(false);
  const [allUsers, setAllUsers] = useState<
    { id: string; email: string; role: string; institution_name: string | null; is_active: boolean; created_at: string }[]
  >([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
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
  const [newUserRole, setNewUserRole] = useState<Exclude<UserRole, "super_admin">>("institution_admin");

  function switchTab(tab: Tab) {
    setActiveTab(tab);
    router.replace(`/admin?tab=${tab}`, { scroll: false });
  }

  useEffect(() => {
    const tab = searchParams.get("tab") as Tab | null;
    if (tab && VALID_TABS.includes(tab) && tab !== activeTab) {
      setActiveTab(tab);
    }
  }, [searchParams, activeTab]);

  async function loadAdminData(nextAuditOffset = auditOffset) {
    setLoading(true);
    try {
      const [pending, approved, suspended, statsRes, logsPage, alerts] = await Promise.all([
        listPendingInstitutions(),
        listApprovedInstitutions(),
        listSuspendedInstitutions(),
        apiFetchWithAuth<ApiEnvelope<Stats>>("/admin/stats"),
        listAuditLogs(AUDIT_LIMIT, nextAuditOffset),
        fetchSecurityAlerts(),
      ]);
      setPendingInstitutions(pending);
      setApprovedInstitutions(approved);
      setSuspendedInstitutions(suspended);
      setAuditLogs(logsPage.items);
      setAuditTotal(logsPage.total);
      setAuditOffset(nextAuditOffset);
      if (statsRes.success) setStats(statsRes.data);
      setSecurityAlerts(alerts);
      setChainStatus(alerts.audit_chain);
      if (!selectedInstitutionId && approved.length > 0) setSelectedInstitutionId(approved[0].id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load admin data.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAdminData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeTab === "manage_users" && allUsers.length === 0) {
      void loadAllUsers();
    }
    if (activeTab === "disputes") {
      void loadDisputes();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  async function handleVerifyChain() {
    setVerifyingChain(true);
    setChainStatus(null);
    try {
      const data = await verifyAuditChain();
      setChainStatus(data);
      if (securityAlerts) {
        setSecurityAlerts({ ...securityAlerts, audit_chain: data });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Chain verification failed.", "error");
    } finally {
      setVerifyingChain(false);
    }
  }

  async function handleExportAudit() {
    setExportingAudit(true);
    try {
      const { resolveApiBase } = await import("@/lib/api");
      const res = await fetch(`${resolveApiBase()}/admin/audit-logs/export`, { credentials: "include", cache: "no-store" });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "ddvs_audit_logs.csv";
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
      const res = await apiFetchWithAuth<
        ApiEnvelope<
          { id: string; email: string; role: string; institution_name: string | null; is_active: boolean; created_at: string }[]
        >
      >("/admin/users");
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
      const res = await apiFetchWithAuth<
        ApiEnvelope<{ total: number; limit: number; offset: number; items: DisputeItem[] }>
      >(`/admin/disputes?limit=${DISPUTES_LIMIT}&offset=${offset}`);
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
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
        `/admin/disputes/${encodeURIComponent(publicDocumentId)}/resolve`,
        { method: "POST" },
      );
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
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/users/${userId}/toggle`, {
        method: "POST",
      });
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

  return (
    <div className="min-h-screen">
      {/* Sticky Top Admin Header & Navbar — Permanently pinned below root site header on scroll */}
      <div className="sticky top-[3.25rem] sm:top-[4.5625rem] z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md shadow-sm transition-all">
        <div className="mx-auto max-w-6xl px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Link href="/" className="text-xs font-medium text-slate-500 hover:text-brand-700 transition-colors">
                  ← Back to Public Site
                </Link>
                <span className="text-slate-300">|</span>
                <h1 className="text-lg font-bold text-slate-900">DDVS Admin Console</h1>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 hidden sm:block">Manage institutions, users, and platform activity.</p>
            </div>
            {currentUser && (
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium uppercase tracking-wide text-slate-600">
                  {currentUser.role.replace("_", " ")}
                </span>
                <Link href="/verify" className="text-sm text-brand-700 underline">Public Verify</Link>
                <AdminOverflowMenu
                  onSelectBilling={() => switchTab("billing")}
                  onSelectSupport={() => switchTab("support")}
                />
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-1 border-t border-slate-100 pt-2 overflow-x-auto">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`px-3 py-1.5 text-sm font-medium transition-colors rounded-md shrink-0 ${
                  activeTab === tab.id
                    ? "bg-brand-50 text-brand-700 font-semibold border-b-2 border-brand-600"
                    : "text-slate-500 hover:text-slate-800 hover:bg-slate-50"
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
      </div>

      <div className="container-page py-6">
        <div className="mx-auto max-w-6xl space-y-4">
          {loading && (
            <div className="grid gap-4 sm:grid-cols-3">
              <CardSkeleton /><CardSkeleton /><CardSkeleton />
            </div>
          )}

        {!loading && (
          <>
            {activeTab === "overview" && (
              <AdminOverviewTab
                stats={stats}
                securityAlerts={securityAlerts}
                verifyingChain={verifyingChain}
                onVerifyChain={() => void handleVerifyChain()}
              />
            )}

            {activeTab === "pending" && (
              <AdminInstitutionsTab
                variant="pending"
                institutions={pendingInstitutions}
                onApprove={(id) => void handleApprove(id)}
                onSelectAction={setInlineAction}
                onOpenBilling={() => switchTab("billing")}
              />
            )}

            {activeTab === "approved" && (
              <AdminInstitutionsTab
                variant="approved"
                institutions={approvedInstitutions}
                onApprove={() => {}}
                onSelectAction={setInlineAction}
                onOpenBilling={() => switchTab("billing")}
              />
            )}

            {activeTab === "suspended" && (
              <AdminInstitutionsTab
                variant="suspended"
                institutions={suspendedInstitutions}
                onApprove={() => {}}
                onSelectAction={setInlineAction}
                onOpenBilling={() => switchTab("billing")}
              />
            )}

            {activeTab === "audit" && (
              <AdminAuditTab
                auditLogs={auditLogs}
                auditTotal={auditTotal}
                auditOffset={auditOffset}
                auditLimit={AUDIT_LIMIT}
                chainStatus={chainStatus}
                verifyingChain={verifyingChain}
                exportingAudit={exportingAudit}
                onVerifyChain={() => void handleVerifyChain()}
                onExportAudit={() => void handleExportAudit()}
                onPageChange={(offset) => void loadAdminData(offset)}
              />
            )}

            {activeTab === "disputes" && (
              <AdminDisputesTab
                disputes={disputes}
                disputesTotal={disputesTotal}
                disputesOffset={disputesOffset}
                disputesLimit={DISPUTES_LIMIT}
                loading={disputesLoading}
                resolvingId={resolvingId}
                onResolve={(id) => void handleResolveDispute(id)}
                onPageChange={(offset) => void loadDisputes(offset)}
              />
            )}

            {activeTab === "manage_users" && (
              <AdminManageUsersTab
                users={allUsers}
                loading={usersLoading}
                togglingUserId={togglingUserId}
                onToggleUser={(id, active) => void handleToggleUser(id, active)}
              />
            )}

            {activeTab === "billing" && <AdminBillingTab />}

            {activeTab === "support" && <AdminSupportTab />}

            {activeTab === "users" && (
              <AdminCreateUserTab
                approvedInstitutions={approvedInstitutions}
                selectedInstitutionId={selectedInstitutionId}
                onInstitutionChange={setSelectedInstitutionId}
                email={newUserEmail}
                onEmailChange={setNewUserEmail}
                password={newUserPassword}
                onPasswordChange={setNewUserPassword}
                role={newUserRole}
                onRoleChange={setNewUserRole}
                creating={creatingUser}
                onSubmit={(e) => void handleCreateUser(e)}
              />
            )}
          </>
        )}
      </div>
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
