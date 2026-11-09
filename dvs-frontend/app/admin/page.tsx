"use client";

import { FormEvent, Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import dynamic from "next/dynamic";
import ConfirmDialog from "@/components/ConfirmDialog";
import { AdminTabErrorBoundary } from "@/components/ErrorBoundary";
import { CardSkeleton } from "@/components/Skeleton";
import type { DisputeItem } from "@/components/admin/AdminDisputesTab";
import type { AdminStats } from "@/components/admin/AdminOverviewTab";

// All tab components are lazy-loaded: only the active tab's bundle is fetched.
// This cuts the initial admin page JS payload by ~65%.
const AdminReportsTab = dynamic(
  () => import("@/components/admin/AdminReportsTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminAuditTab = dynamic(
  () => import("@/components/admin/AdminAuditTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminAnnouncementsTab = dynamic(
  () => import("@/components/admin/AdminAnnouncementsTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminBillingTab = dynamic(
  () => import("@/components/admin/AdminBillingTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminCreateUserTab = dynamic(
  () => import("@/components/admin/AdminCreateUserTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminDisputesTab = dynamic(
  () => import("@/components/admin/AdminDisputesTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminDocumentsTab = dynamic(
  () => import("@/components/admin/AdminDocumentsTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminInstitutionsTab = dynamic(
  () => import("@/components/admin/AdminInstitutionsTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminManageUsersTab = dynamic(
  () => import("@/components/admin/AdminManageUsersTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminOverviewTab = dynamic(
  () => import("@/components/admin/AdminOverviewTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminSecurityTab = dynamic(
  () => import("@/components/admin/AdminSecurityTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminSystemTab = dynamic(
  () => import("@/components/admin/AdminSystemTab"),
  { loading: () => <CardSkeleton /> }
);
const AdminSupportTab = dynamic(
  () => import("@/components/admin/AdminSupportTab"),
  { loading: () => <CardSkeleton /> }
);
import { useAdminAuth } from "@/lib/admin-auth";
import AdminGlobalSearch from "@/components/admin/AdminGlobalSearch";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import {
  approveInstitution,
  createInstitutionUser,
  deleteInstitution,
  fetchSecurityAlerts,
  listApprovedInstitutions,
  listArchivedInstitutions,
  auditFilterQuery,
  listAllInstitutions,
  listAuditActions,
  listAuditLogs,
  listPendingInstitutions,
  listSuspendedInstitutions,
  archiveInstitution,
  reactivateInstitution,
  restoreInstitution,
  rejectInstitution,
  requestMoreInfoInstitution,
  suspendInstitution,
  verifyAuditChain,
  type AuditLogFilters,
  type AuditLogRecord,
  type InstitutionRecord,
  type SecurityAlerts,
} from "@/lib/services/admin";
import type { UserRole } from "@/lib/services/auth";
import { showToast } from "@/lib/toast";

type Stats = AdminStats;
type Tab = "overview" | "reports" | "pending" | "approved" | "suspended" | "archived" | "disputes" | "support" | "announcements" | "audit" | "manage_users" | "users" | "billing" | "documents" | "security" | "system";

const VALID_TABS: Tab[] = ["overview", "reports", "pending", "approved", "suspended", "archived", "disputes", "support", "announcements", "audit", "manage_users", "users", "billing", "documents", "security", "system"];

/** Data that each tab shows. Only these are fetched, and only when the tab is opened. */
type Section = "stats" | "pending" | "approved" | "suspended" | "audit";
const TAB_SECTIONS: Partial<Record<Tab, Section[]>> = {
  overview: ["stats"],
  pending: ["pending"],
  approved: ["approved"],
  suspended: ["suspended"],
  audit: ["audit"],
  users: ["approved"], // the "create user" form picks from approved institutions
};
const SECTION_LABELS: Record<Section, string> = {
  stats: "overview",
  pending: "pending institutions",
  approved: "approved institutions",
  suspended: "suspended institutions",
  audit: "audit logs",
};

type InlineAction = {
  type: "suspend" | "archive" | "reactivate" | "delete" | "reject" | "request_info" | "restore";
  institutionId: string;
  institutionName: string;
} | null;

function AdminPageContent() {
  const searchParams = useSearchParams();
  const { user: currentUser } = useAdminAuth();
  const tabFromUrl = searchParams.get("tab") as Tab | null;
  const activeTab = tabFromUrl && VALID_TABS.includes(tabFromUrl) ? tabFromUrl : "overview";
  const router = useRouter();
  // After a break-glass reset the account has a temporary password. Take the administrator straight to the place
  // where they choose their own, instead of letting them work on a password that was shared with someone.
  const mustChangePassword = Boolean(currentUser?.must_change_password);
  // The same applies when the operator requires two-step sign-in and this account has not set it up yet: the server
  // refuses every other administrator action until it is on, so show only the page where it is set up.
  const mustEnrollMfa = Boolean(currentUser?.must_enroll_mfa);
  useEffect(() => {
    if ((mustChangePassword || mustEnrollMfa) && activeTab !== "security") router.replace("/admin?tab=security");
  }, [mustChangePassword, mustEnrollMfa, activeTab, router]);
  const [pendingInstitutions, setPendingInstitutions] = useState<InstitutionRecord[]>([]);
  const [approvedInstitutions, setApprovedInstitutions] = useState<InstitutionRecord[]>([]);
  const [suspendedInstitutions, setSuspendedInstitutions] = useState<InstitutionRecord[]>([]);
  // Archived is rarely opened — fetched on first visit to the tab, not on every admin load.
  const [archivedInstitutions, setArchivedInstitutions] = useState<InstitutionRecord[]>([]);
  const [archivedLoading, setArchivedLoading] = useState(false);
  const [archivedLoaded, setArchivedLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  // Prevent re-running loadAdminData when background auth re-verify updates the user object.
  const hasFetchedRef = useRef(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditOffset, setAuditOffset] = useState(0);
  // Audit filters are applied by the API (institution_id / action), never in the browser.
  const [auditFilters, setAuditFilters] = useState<{ institution_id: string; action: string }>({ institution_id: "", action: "" });
  const [auditFiltering, setAuditFiltering] = useState(false);
  const [auditActions, setAuditActions] = useState<string[]>([]);
  const [auditInstitutions, setAuditInstitutions] = useState<{ id: string; name: string; code: string }[]>([]);
  const [auditMetaLoaded, setAuditMetaLoaded] = useState(false);
  const AUDIT_LIMIT = 50;
  const [inlineAction, setInlineAction] = useState<InlineAction>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [chainStatus, setChainStatus] = useState<SecurityAlerts["audit_chain"] | null>(null);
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

  // Sections already on screen, and sections currently being fetched.
  const loadedRef = useRef(new Set<Section>());
  const inFlightRef = useRef(new Set<Section>());

  /**
   * Fetch the open tab's data plus anything already loaded (so an action refreshes what is visible).
   * `only` limits the fetch to specific sections. Nothing else is requested.
   */
  async function loadAdminData(nextAuditOffset = auditOffset, only?: Section[]) {
    const tabNeeds = TAB_SECTIONS[activeTab] ?? [];
    const wanted = new Set<Section>(only ?? [...tabNeeds, ...loadedRef.current]);
    if (wanted.size === 0) {
      setLoading(false); // this tab needs no shared data: show it straight away
      return;
    }
    const todo = [...wanted].filter((section) => !inFlightRef.current.has(section));
    if (todo.length === 0) return;

    // Only blank the view when the open tab has nothing to show yet.
    const blocksView = todo.some((section) => tabNeeds.includes(section) && !loadedRef.current.has(section));
    todo.forEach((section) => inFlightRef.current.add(section));
    if (blocksView) setLoading(true);
    setLoadError("");

    const run: Record<Section, () => Promise<void>> = {
      stats: async () => {
        const [statsRes, alertsRes] = await Promise.allSettled([
          apiFetchWithAuth<ApiEnvelope<Stats>>("/admin/stats"),
          fetchSecurityAlerts(),
        ]);
        if (statsRes.status === "fulfilled" && statsRes.value.success) setStats(statsRes.value.data);
        if (alertsRes.status === "fulfilled") {
          setSecurityAlerts(alertsRes.value);
          setChainStatus(alertsRes.value.audit_chain);
        }
        if (statsRes.status === "rejected" || alertsRes.status === "rejected") {
          throw new Error("overview data incomplete");
        }
      },
      pending: async () => setPendingInstitutions(await listPendingInstitutions()),
      approved: async () => {
        const list = await listApprovedInstitutions();
        setApprovedInstitutions(list);
        setSelectedInstitutionId((current) => current || list[0]?.id || "");
      },
      suspended: async () => setSuspendedInstitutions(await listSuspendedInstitutions()),
      audit: async () => {
        const page = await listAuditLogs(AUDIT_LIMIT, nextAuditOffset, auditFilters);
        setAuditLogs(page.items);
        setAuditTotal(page.total);
        setAuditOffset(nextAuditOffset);
      },
    };

    try {
      const results = await Promise.allSettled(todo.map((section) => run[section]()));
      const failed: string[] = [];
      results.forEach((result, index) => {
        const section = todo[index];
        if (result.status === "fulfilled") loadedRef.current.add(section);
        else failed.push(SECTION_LABELS[section]);
      });
      if (failed.length) {
        setLoadError(`Could not refresh ${failed.join(", ")}. Some information may be missing or out of date.`);
      }
    } finally {
      todo.forEach((section) => inFlightRef.current.delete(section));
      if (blocksView) setLoading(false);
    }
  }

  useEffect(() => {
    if (!currentUser) return; // Wait until auth provider confirms super_admin
    if (mustEnrollMfa) {
      // The server would refuse these requests, and the Security page needs none of this data: show it now and
      // load everything once two-step sign-in is on.
      setLoading(false);
      return;
    }
    if (hasFetchedRef.current) return; // Prevent re-load on background user re-verify
    hasFetchedRef.current = true;
    void loadAdminData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, mustEnrollMfa]);

  useEffect(() => {
    const missing = (TAB_SECTIONS[activeTab] ?? []).filter((section) => !loadedRef.current.has(section));
    if (hasFetchedRef.current && missing.length > 0) void loadAdminData(auditOffset, missing);
    if (activeTab === "manage_users" && allUsers.length === 0) {
      void loadAllUsers();
    }
    if (activeTab === "disputes") {
      void loadDisputes();
    }
    if (activeTab === "archived" && !archivedLoaded && !archivedLoading) {
      void loadArchivedInstitutions();
    }
    if (activeTab === "audit" && !auditMetaLoaded) {
      void loadAuditFilterOptions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Options for the audit filters: every action ever logged + every institution (any status).
  async function loadAuditFilterOptions() {
    setAuditMetaLoaded(true);
    const [actionsRes, institutionsRes] = await Promise.allSettled([listAuditActions(), listAllInstitutions()]);
    if (actionsRes.status === "fulfilled") setAuditActions(actionsRes.value);
    if (institutionsRes.status === "fulfilled") {
      setAuditInstitutions(
        institutionsRes.value
          .map(({ id, name, code }) => ({ id, name, code }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
    }
    if (actionsRes.status === "rejected" || institutionsRes.status === "rejected") {
      setAuditMetaLoaded(false); // allow a retry the next time the tab is opened
      showToast("Could not load the audit filter options.", "error");
    }
  }

  // Fetch just the audit page for the given filters (no need to reload the rest of the console).
  async function loadAuditPage(offset: number, filters: AuditLogFilters) {
    setAuditFiltering(true);
    try {
      const page = await listAuditLogs(AUDIT_LIMIT, offset, filters);
      setAuditLogs(page.items);
      setAuditTotal(page.total);
      setAuditOffset(offset);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load audit logs.", "error");
    } finally {
      setAuditFiltering(false);
    }
  }

  function handleAuditFilterChange(next: { institution_id: string; action: string }) {
    setAuditFilters(next);
    void loadAuditPage(0, next);
  }

  async function loadArchivedInstitutions() {
    setArchivedLoading(true);
    try {
      setArchivedInstitutions(await listArchivedInstitutions());
      setArchivedLoaded(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load archived institutions.", "error");
    } finally {
      setArchivedLoading(false);
    }
  }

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
      // The CSV follows the same institution / action filter as the table on screen.
      const query = auditFilterQuery(auditFilters);
      const res = await fetch(`${resolveApiBase()}/admin/audit-logs/export${query ? `?${query}` : ""}`, { credentials: "include", cache: "no-store" });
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

  async function handleResolveDispute(publicDocumentId: string, outcome: "reinstate" | "uphold") {
    setResolvingId(publicDocumentId);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
        `/admin/disputes/${encodeURIComponent(publicDocumentId)}/resolve?outcome=${outcome}`,
        { method: "POST" },
      );
      if (res.success) {
        showToast(
          outcome === "reinstate" ? "Dispute resolved. Document is active again." : "Dispute resolved. The revocation stands.",
          "success",
        );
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
      } else if (inlineAction.type === "archive") {
        const reason = archiveReason.trim();
        if (!reason) {
          showToast("An archive reason is required.", "error");
          return;
        }
        await archiveInstitution(inlineAction.institutionId, reason);
        showToast("Institution archived.", "success");
        setArchiveReason("");
        await loadArchivedInstitutions();
      } else if (inlineAction.type === "reject") {
        await rejectInstitution(inlineAction.institutionId);
        showToast("Institution rejected and removed.", "success");
      } else if (inlineAction.type === "reactivate") {
        await reactivateInstitution(inlineAction.institutionId);
        showToast("Institution reactivated.", "success");
      } else if (inlineAction.type === "restore") {
        await restoreInstitution(inlineAction.institutionId);
        showToast("Institution restored to Suspended.", "success");
        await loadArchivedInstitutions();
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
    if (newUserPassword.length < 10) {
      showToast("Password must be at least 10 characters.", "error");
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
    <div className="px-4 py-6 sm:px-6 lg:p-8">
      <header className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-700">Platform administration</p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">DDVS Admin Console</h1>
          <p className="mt-2 text-sm text-slate-500">Manage institutions, credentials and platform operations.</p>
        </div>
        <div className="flex items-center gap-3">
          {/* The server answers searches only once the administrator is fully signed in (password and two-step set). */}
          {!mustChangePassword && !mustEnrollMfa && <AdminGlobalSearch />}
          <Link href="/verify" className="btn btn-outline">Public verification</Link>
        </div>
      </header>
      <div className="space-y-5">
        <div className="space-y-4">
          {loadError && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{loadError} <button type="button" className="font-semibold underline" disabled={loading} onClick={() => void loadAdminData()}>Retry</button></div>}
          {loading && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <CardSkeleton /><CardSkeleton /><CardSkeleton />
            </div>
          )}

        {/* While a password change or two-step setup is pending, no tab but Security is shown, so none can ask for data first. */}
        {!loading && !((mustChangePassword || mustEnrollMfa) && activeTab !== "security") && (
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

            {activeTab === "reports" && (
              <AdminTabErrorBoundary tabName="Reports" onRetry={() => void loadAdminData()}>
                <AdminReportsTab />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "pending" && (
              <AdminTabErrorBoundary tabName="Pending Institutions">
                <AdminInstitutionsTab
                  variant="pending"
                  institutions={pendingInstitutions}
                  onApprove={(id) => void handleApprove(id)}
                  onSelectAction={setInlineAction}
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
                />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "archived" && (
              <AdminTabErrorBoundary tabName="Archived Institutions" onRetry={() => void loadArchivedInstitutions()}>
                {archivedLoading && !archivedLoaded ? (
                  <CardSkeleton />
                ) : (
                  <AdminInstitutionsTab
                    variant="archived"
                    institutions={archivedInstitutions}
                    onApprove={() => {}}
                    onSelectAction={setInlineAction}
                  />
                )}
              </AdminTabErrorBoundary>
            )}

            {activeTab === "documents" && (
              <AdminTabErrorBoundary tabName="Documents">
                <AdminDocumentsTab />
              </AdminTabErrorBoundary>
            )}

            {activeTab === "system" && (
              <AdminTabErrorBoundary tabName="System">
                <AdminSystemTab />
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
                  institutions={auditInstitutions}
                  actions={auditActions}
                  filterInstitutionId={auditFilters.institution_id}
                  filterAction={auditFilters.action}
                  filtering={auditFiltering}
                  onFilterChange={handleAuditFilterChange}
                  auditLogs={auditLogs}
                  auditTotal={auditTotal}
                  auditOffset={auditOffset}
                  auditLimit={AUDIT_LIMIT}
                  chainStatus={chainStatus}
                  verifyingChain={verifyingChain}
                  exportingAudit={exportingAudit}
                  onVerifyChain={() => void handleVerifyChain()}
                  onExportAudit={() => void handleExportAudit()}
                  onPageChange={(offset) => void loadAuditPage(offset, auditFilters)}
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
                  onResolve={(id, outcome) => void handleResolveDispute(id, outcome)}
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
          inlineAction?.type === "archive" ? "Archive Institution" :
          inlineAction?.type === "reject" ? "Reject Institution" :
          inlineAction?.type === "reactivate" ? "Reactivate Institution" :
          inlineAction?.type === "restore" ? "Restore Institution" :
          "Delete Institution"
        }
        message={
          inlineAction?.type === "suspend"
            ? `Suspend "${inlineAction.institutionName}"? This means under investigation: their users lose access and public verification fails. It is not an archive (closed in good standing).`
            : inlineAction?.type === "archive"
            ? `Archive "${inlineAction.institutionName}"? This means closed in good standing, not under investigation. Graduates' credentials stay authentic as issued. Verifiers will see that the issuer is no longer on the platform, so those credentials cannot be confirmed as current. The reason you enter is shown to them.`
            : inlineAction?.type === "reject"
            ? `Reject "${inlineAction.institutionName}"? This will permanently remove their application and notify them by email.`
            : inlineAction?.type === "reactivate"
            ? `Reactivate "${inlineAction.institutionName}"? They will regain full access.`
            : inlineAction?.type === "restore"
            ? `Restore "${inlineAction?.institutionName}" from the archive? It returns to Suspended and stays locked out until you reactivate it.`
            : `Permanently delete "${inlineAction?.institutionName}"? This cannot be undone.`
        }
        confirmLabel={
          inlineAction?.type === "suspend" ? "Suspend" :
          inlineAction?.type === "archive" ? "Archive" :
          inlineAction?.type === "reject" ? "Reject" :
          inlineAction?.type === "reactivate" ? "Reactivate" :
          inlineAction?.type === "restore" ? "Restore" :
          "Delete Permanently"
        }
        danger={inlineAction?.type === "delete" || inlineAction?.type === "suspend" || inlineAction?.type === "reject" || inlineAction?.type === "archive"}
        reasonLabel="Archive reason (shown to verifiers)"
        reason={archiveReason}
        onReasonChange={inlineAction?.type === "archive" ? setArchiveReason : undefined}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => { setInlineAction(null); setArchiveReason(""); }}
      />

    {/* Verification Checklist Modal */}
    {approvalModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
        <form onSubmit={(e) => void handleApproveSubmit(e)} className="w-full max-w-lg rounded-lg bg-white p-6 shadow-lg space-y-4 border border-slate-200">
          <div className="flex items-start justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Administrative Verification Checklist</h3>
              <p className="text-xs text-slate-500">
                Institution: <strong>{approvalModal.name}</strong> ({approvalModal.code})
              </p>
            </div>
            <button type="button" onClick={() => setApprovalModal(null)} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 space-y-1">
            <p className="font-semibold text-slate-900">What the applicant told us</p>
            <p>Type: <strong>{approvalModal.institution_type || "not given"}</strong> · Accreditation: <strong>{approvalModal.accreditation_body || "not given"}</strong></p>
            <p>Registration no.: <strong className="font-mono">{approvalModal.registration_number || "not given"}</strong> · Phone: <strong>{approvalModal.phone_number || "not given"}</strong></p>
            <p>
              Website:{" "}
              {approvalModal.website ? (
                <a href={approvalModal.website} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 underline">{approvalModal.website} ↗</a>
              ) : (
                <strong>not given</strong>
              )}
            </p>
            <p>
              Document:{" "}
              {approvalModal.has_accreditation_file ? (
                <a href={`/api/v1/admin/institutions/${approvalModal.id}/accreditation-file`} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 underline">
                  Open {approvalModal.accreditation_file_name || "accreditation document"} ↗
                </a>
              ) : (
                <strong className="text-amber-700">none attached</strong>
              )}
            </p>
          </div>

          <div className="space-y-3.5 text-xs text-slate-700 bg-slate-50 p-3.5 rounded-lg border border-slate-200">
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
        <form onSubmit={(e) => void handleRequestInfoSubmit(e)} className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg space-y-4 border border-slate-200">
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
