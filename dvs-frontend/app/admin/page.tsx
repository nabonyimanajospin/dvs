"use client";

import { FormEvent, Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import AdminAuditTab from "@/components/admin/AdminAuditTab";
import AdminAnnouncementsTab from "@/components/admin/AdminAnnouncementsTab";
import AdminBillingTab from "@/components/admin/AdminBillingTab";
import AdminCreateUserTab from "@/components/admin/AdminCreateUserTab";
import AdminDisputesTab, { type DisputeItem } from "@/components/admin/AdminDisputesTab";
import AdminDocumentsTab from "@/components/admin/AdminDocumentsTab";
import AdminInstitutionsTab from "@/components/admin/AdminInstitutionsTab";
import AdminManageUsersTab from "@/components/admin/AdminManageUsersTab";
import AdminOverviewTab, { type AdminStats } from "@/components/admin/AdminOverviewTab";
import AdminSecurityTab from "@/components/admin/AdminSecurityTab";
import AdminSupportTab from "@/components/admin/AdminSupportTab";
import ConfirmDialog from "@/components/ConfirmDialog";
import { AdminTabErrorBoundary } from "@/components/ErrorBoundary";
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
  requestMoreInfoInstitution,
  suspendInstitution,
  verifyAuditChain,
  type AuditLogRecord,
  type InstitutionRecord,
  type SecurityAlerts,
} from "@/lib/services/admin";
import type { UserRole } from "@/lib/services/auth";
import { showToast } from "@/lib/toast";

type Stats = AdminStats;
type Tab = "overview" | "pending" | "approved" | "suspended" | "disputes" | "support" | "announcements" | "audit" | "manage_users" | "users" | "billing" | "documents" | "security";

const VALID_TABS: Tab[] = ["overview", "pending", "approved", "suspended", "disputes", "support", "announcements", "audit", "manage_users", "users", "billing", "documents", "security"];

type InlineAction = {
  type: "suspend" | "reactivate" | "delete" | "reject" | "request_info";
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
  const [loadError, setLoadError] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  // Prevent re-running loadAdminData when background auth re-verify updates the user object.
  const hasFetchedRef = useRef(false);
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
    setLoadError("");
    try {
      const [pendingRes, approvedRes, suspendedRes, statsRes, logsRes, alertsRes] =
        await Promise.allSettled([
          listPendingInstitutions(),
          listApprovedInstitutions(),
          listSuspendedInstitutions(),
          apiFetchWithAuth<ApiEnvelope<Stats>>("/admin/stats"),
          listAuditLogs(AUDIT_LIMIT, nextAuditOffset),
          fetchSecurityAlerts(),
        ]);

      if (pendingRes.status === "fulfilled") setPendingInstitutions(pendingRes.value);
      if (approvedRes.status === "fulfilled") {
        setApprovedInstitutions(approvedRes.value);
        if (!selectedInstitutionId && approvedRes.value.length > 0)
          setSelectedInstitutionId(approvedRes.value[0].id);
      }
      if (suspendedRes.status === "fulfilled") setSuspendedInstitutions(suspendedRes.value);
      if (statsRes.status === "fulfilled" && statsRes.value.success) setStats(statsRes.value.data);
      if (logsRes.status === "fulfilled") {
        setAuditLogs(logsRes.value.items);
        setAuditTotal(logsRes.value.total);
        setAuditOffset(nextAuditOffset);
      }
      if (alertsRes.status === "fulfilled") {
        setSecurityAlerts(alertsRes.value);
        setChainStatus(alertsRes.value.audit_chain);
      }

      const sections = ["pending institutions", "approved institutions", "suspended institutions", "overview", "audit logs", "security alerts"];
      const failed = [pendingRes, approvedRes, suspendedRes, statsRes, logsRes, alertsRes]
        .flatMap((result, index) => result.status === "rejected" ? [sections[index]] : []);
      if (failed.length) {
        setLoadError(`Could not refresh ${failed.join(", ")}. Some information may be missing or out of date.`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load admin data.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!currentUser) return; // Wait until auth provider confirms super_admin
    if (hasFetchedRef.current) return; // Prevent re-load on background user re-verify
    hasFetchedRef.current = true;
    void loadAdminData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser]);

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

  const [approvalModal, setApprovalModal] = useState<InstitutionRecord | null>(null);
  const [requestInfoModal, setRequestInfoModal] = useState<InstitutionRecord | null>(null);
  const [requestInfoMessage, setRequestInfoMessage] = useState("");
  const [checklist, setChecklist] = useState({
    reg_num_verified: false,
    phone_independently_verified: false,
    web_presence_verified: false,
    email_domain_verified: false,
    verification_notes: "",
  });

  async function handleApproveSubmit(e: FormEvent) {
    e.preventDefault();
    if (!approvalModal) return;
    try {
      await approveInstitution(approvalModal.id, checklist);
      showToast(`Institution ${approvalModal.name} approved with verified checklist.`, "success");
      setApprovalModal(null);
      setChecklist({
        reg_num_verified: false,
        phone_independently_verified: false,
        web_presence_verified: false,
        email_domain_verified: false,
        verification_notes: "",
      });
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to approve.", "error");
    }
  }

  async function handleRequestInfoSubmit(e: FormEvent) {
    e.preventDefault();
    if (!requestInfoModal || !requestInfoMessage.trim()) {
      showToast("Please enter a message explaining what info is needed.", "error");
      return;
    }
    try {
      await requestMoreInfoInstitution(requestInfoModal.id, requestInfoMessage.trim());
      showToast(`Information request sent to ${requestInfoModal.name}.`, "info");
      setRequestInfoModal(null);
      setRequestInfoMessage("");
      await loadAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to request info.", "error");
    }
  }

  function handleApprove(institutionId: string) {
    const inst = pendingInstitutions.find((i) => i.id === institutionId);
    if (inst) setApprovalModal(inst);
  }

  async function handleConfirmAction() {
    if (!inlineAction || actionBusy) return;
    setActionBusy(true);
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
    } finally {
      setActionBusy(false);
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
      await loadAllUsers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to create user.", "error");
    } finally {
      setCreatingUser(false);
    }
  }

  return (
    <div className="min-h-screen">
      {/* Sticky Admin Header */}
      <div className="sticky top-[3.25rem] sm:top-[4.5625rem] z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md shadow-sm">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">

          {/* Top identity row */}
          <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <Link href="/" className="text-xs font-medium text-slate-400 hover:text-brand-700 transition-colors shrink-0">
                ← Site
              </Link>
              <span className="text-slate-200" aria-hidden>|</span>
              <h1 className="text-sm font-bold text-slate-900 truncate">DDVS Admin Console</h1>
            </div>
            {currentUser && (
              <div className="flex items-center gap-2 shrink-0">
                <span className="badge badge-purple hidden sm:inline-flex items-center gap-1 font-mono text-[11px]">
                  👤 {currentUser.email || "superadmin@dvs.rw"} (SUPER ADMIN)
                </span>
                <Link
                  href="/verify"
                  className="rounded-md border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-brand-700 transition-colors"
                >
                  Public Verify ↗
                </Link>
              </div>
            )}
          </div>

          {/* Grouped tab nav */}
          <div className="scroll-fade-x flex items-center gap-0.5 border-t border-slate-100">

            {/* Group: Institutions */}
            {([
              { id: "overview" as Tab, label: "Overview" },
              { id: "pending" as Tab, label: "Pending" },
              { id: "approved" as Tab, label: "Approved" },
              { id: "suspended" as Tab, label: "Suspended" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`relative flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? "border-b-2 border-brand-600 text-brand-700"
                    : "border-b-2 border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {tab.label}
                {tab.id === "pending" && pendingInstitutions.length > 0 && (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                    {pendingInstitutions.length}
                  </span>
                )}
              </button>
            ))}

            {/* Divider */}
            <span className="mx-1 h-4 w-px shrink-0 bg-slate-200" aria-hidden />

            {/* Group: Operations */}
            {([
              { id: "documents" as Tab, label: "Global Documents" },
              { id: "disputes" as Tab, label: "Disputes" },
              { id: "audit" as Tab, label: "Audit Log" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`relative flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? "border-b-2 border-brand-600 text-brand-700"
                    : "border-b-2 border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {tab.label}
                {tab.id === "disputes" && disputesTotal > 0 && (
                  <span className="rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-700">
                    {disputesTotal}
                  </span>
                )}
              </button>
            ))}

            {/* Divider */}
            <span className="mx-1 h-4 w-px shrink-0 bg-slate-200" aria-hidden />

            {/* Group: Team */}
            {([
              { id: "manage_users" as Tab, label: "All Users" },
              { id: "users" as Tab, label: "Create User" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`relative flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? "border-b-2 border-brand-600 text-brand-700"
                    : "border-b-2 border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {tab.label}
              </button>
            ))}

            {/* Divider */}
            <span className="mx-1 h-4 w-px shrink-0 bg-slate-200" aria-hidden />

            {/* Group: Platform */}
            {([
              { id: "security" as Tab, label: "Security & MFA" },
              { id: "billing" as Tab, label: "Billing" },
              { id: "support" as Tab, label: "Messages" },
              { id: "announcements" as Tab, label: "Announcements" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`relative flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? "border-b-2 border-brand-600 text-brand-700"
                    : "border-b-2 border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="container-page py-6">
        <div className="mx-auto max-w-6xl space-y-4">
          {loadError && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{loadError} <button type="button" className="font-semibold underline" disabled={loading} onClick={() => void loadAdminData()}>Retry</button></div>}
          {loading && (
            <div className="grid gap-4 sm:grid-cols-3">
              <CardSkeleton /><CardSkeleton /><CardSkeleton />
            </div>
          )}

        {!loading && (
          <>
            {activeTab === "overview" && (
              <AdminTabErrorBoundary tabName="Overview" onRetry={() => void loadAdminData()}>
                <AdminOverviewTab
                  stats={stats}
                  securityAlerts={securityAlerts}
                  verifyingChain={verifyingChain}
                  onVerifyChain={() => void handleVerifyChain()}
                  onRetry={() => void loadAdminData()}
                />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "pending" && (
              <AdminTabErrorBoundary tabName="Pending Institutions">
                <AdminInstitutionsTab
                  variant="pending"
                  institutions={pendingInstitutions}
                  onApprove={(id) => void handleApprove(id)}
                  onSelectAction={setInlineAction}
                  onOpenBilling={() => switchTab("billing")}
                />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "approved" && (
              <AdminTabErrorBoundary tabName="Approved Institutions">
                <AdminInstitutionsTab
                  variant="approved"
                  institutions={approvedInstitutions}
                  onApprove={() => {}}
                  onSelectAction={setInlineAction}
                  onOpenBilling={() => switchTab("billing")}
                />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "suspended" && (
              <AdminTabErrorBoundary tabName="Suspended Institutions">
                <AdminInstitutionsTab
                  variant="suspended"
                  institutions={suspendedInstitutions}
                  onApprove={() => {}}
                  onSelectAction={setInlineAction}
                  onOpenBilling={() => switchTab("billing")}
                />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "documents" && (
              <AdminTabErrorBoundary tabName="Documents">
                <AdminDocumentsTab />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "security" && (
              <AdminTabErrorBoundary tabName="Security">
                <AdminSecurityTab />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "audit" && (
              <AdminTabErrorBoundary tabName="Audit Logs" onRetry={() => void loadAdminData()}>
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
              </AdminTabErrorBoundary>
            )}

            {activeTab === "disputes" && (
              <AdminTabErrorBoundary tabName="Disputes" onRetry={() => void loadDisputes()}>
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
              </AdminTabErrorBoundary>
            )}

            {activeTab === "manage_users" && (
              <AdminTabErrorBoundary tabName="All Users" onRetry={() => void loadAllUsers()}>
                <AdminManageUsersTab
                  users={allUsers}
                  loading={usersLoading}
                  togglingUserId={togglingUserId}
                  onToggleUser={(id, active) => void handleToggleUser(id, active)}
                />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "billing" && (
              <AdminTabErrorBoundary tabName="Billing">
                <AdminBillingTab />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "support" && (
              <AdminTabErrorBoundary tabName="Support Messages">
                <AdminSupportTab />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "announcements" && (
              <AdminTabErrorBoundary tabName="Announcements"><AdminAnnouncementsTab /></AdminTabErrorBoundary>
            )}

            {activeTab === "users" && (
              <AdminTabErrorBoundary tabName="Create User">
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
              </AdminTabErrorBoundary>
            )}
          </>
        )}
      </div>
    </div>

    <ConfirmDialog
        open={!!inlineAction}
        busy={actionBusy}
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

    {/* Verification Checklist Modal */}
    {approvalModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
        <form onSubmit={(e) => void handleApproveSubmit(e)} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4 border border-slate-200">
          <div className="flex items-start justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Administrative Verification Checklist</h3>
              <p className="text-xs text-slate-500">
                Institution: <strong>{approvalModal.name}</strong> ({approvalModal.code})
              </p>
            </div>
            <button type="button" onClick={() => setApprovalModal(null)} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
          </div>

          <div className="space-y-3.5 text-xs text-slate-700 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <p className="font-semibold text-slate-900">Verify and check off all four requirements before approving:</p>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 rounded border-slate-300 accent-brand-600 h-4 w-4"
                checked={checklist.reg_num_verified}
                onChange={(e) => setChecklist({ ...checklist, reg_num_verified: e.target.checked })}
              />
              <span><strong>Registration Number Verified:</strong> Checked independently against MINEDUC / RDB / RTB records.</span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 rounded border-slate-300 accent-brand-600 h-4 w-4"
                checked={checklist.phone_independently_verified}
                onChange={(e) => setChecklist({ ...checklist, phone_independently_verified: e.target.checked })}
              />
              <span><strong>Independently-Found Phone Verified:</strong> Called an independently-found phone number and confirmed with official representative.</span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 rounded border-slate-300 accent-brand-600 h-4 w-4"
                checked={checklist.web_presence_verified}
                onChange={(e) => setChecklist({ ...checklist, web_presence_verified: e.target.checked })}
              />
              <span><strong>Public Web Presence Verified:</strong> Consistent public website / portal matching submitted application.</span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 rounded border-slate-300 accent-brand-600 h-4 w-4"
                checked={checklist.email_domain_verified}
                onChange={(e) => setChecklist({ ...checklist, email_domain_verified: e.target.checked })}
              />
              <span><strong>Email Domain Matches Institution:</strong> Official domain ({approvalModal.official_email}) matches institution identity.</span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Superadmin Verification Notes
            </label>
            <textarea
              rows={2}
              className="input text-xs w-full"
              placeholder="e.g. Verified via MINEDUC registry portal. Called Registrar at +250 788 123 456."
              value={checklist.verification_notes}
              onChange={(e) => setChecklist({ ...checklist, verification_notes: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setApprovalModal(null)} className="btn btn-outline text-xs py-2">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary text-xs py-2">
              Confirm Approval & Grant Access →
            </button>
          </div>
        </form>
      </div>
    )}

    {/* Request Additional Information Modal */}
    {requestInfoModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
        <form onSubmit={(e) => void handleRequestInfoSubmit(e)} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4 border border-slate-200">
          <div className="flex items-start justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Request Additional Information</h3>
              <p className="text-xs text-slate-500">
                Institution: <strong>{requestInfoModal.name}</strong>
              </p>
            </div>
            <button type="button" onClick={() => setRequestInfoModal(null)} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Message to Institution (Required) *
            </label>
            <textarea
              rows={4}
              required
              className="input text-xs w-full"
              placeholder="e.g. Please provide your RTB accreditation certificate and proof of official campus address."
              value={requestInfoMessage}
              onChange={(e) => setRequestInfoMessage(e.target.value)}
            />
          </div>

          <p className="text-[11px] text-slate-500">
            The institution will be notified by email with this message and moved to the <strong>Needs Info</strong> state without being rejected.
          </p>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={() => setRequestInfoModal(null)} className="btn btn-outline text-xs py-2">
              Cancel
            </button>
            <button type="submit" className="btn bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold py-2">
              Send Request & Set Needs Info →
            </button>
          </div>
        </form>
      </div>
    )}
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
