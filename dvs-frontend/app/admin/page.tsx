"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import { CardSkeleton, TableSkeleton } from "@/components/Skeleton";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { isSuperAdmin, resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import {
  approveInstitution,
  createInstitutionUser,
  deleteInstitution,
  listAuditLogs,
  listApprovedInstitutions,
  listPendingInstitutions,
  listSuspendedInstitutions,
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
  documents: { total: number; active: number; revoked: number };
  verifications: { total: number; verified: number; not_found: number };
  recent_verifications: { document_id: string; outcome: string; ip: string; checked_at: string }[];
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };
type Tab = "overview" | "pending" | "approved" | "suspended" | "audit" | "users";
type InlineAction = {
  type: "suspend" | "reactivate" | "delete";
  institutionId: string;
  institutionName: string;
} | null;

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
  { id: "audit", label: "Audit Logs" },
  { id: "users", label: "Create User" },
];

export default function AdminPage() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("overview");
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

  // Inline confirmation panel rendered inside the table row context
  function InlineConfirm({ item }: { item: InstitutionRecord }) {
    if (!inlineAction || inlineAction.institutionId !== item.id) return null;
    const isDelete = inlineAction.type === "delete";
    return (
      <tr>
        <td colSpan={4} className={`px-4 py-3 ${isDelete ? "bg-red-50" : "bg-amber-50"}`}>
          <p className={`text-sm font-semibold ${isDelete ? "text-red-900" : "text-amber-900"}`}>
            Are you sure?
          </p>
          <p className={`mt-1 text-sm ${isDelete ? "text-red-800" : "text-amber-800"}`}>
            {inlineAction.type === "suspend" && `Suspend "${item.name}"? Their users will lose access immediately.`}
            {inlineAction.type === "reactivate" && `Reactivate "${item.name}"? They will regain full access.`}
            {inlineAction.type === "delete" && `Permanently delete "${item.name}"? This cannot be undone.`}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              className={`btn text-sm ${isDelete ? "btn-primary bg-red-600 hover:bg-red-700" : "btn-primary"}`}
              type="button"
              onClick={() => void handleConfirmAction()}
            >
              Confirm
            </button>
            <button className="btn btn-outline text-sm" type="button" onClick={() => setInlineAction(null)}>
              Cancel
            </button>
          </div>
        </td>
      </tr>
    );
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
      <div className="mx-auto max-w-6xl space-y-6">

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
                      <div className="mt-2 flex gap-3 text-xs text-slate-500">
                        <span className="text-green-600">{stats.documents.active} active</span>
                        <span className="text-red-600">{stats.documents.revoked} revoked</span>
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
                        </tr>
                      </thead>
                      <tbody>
                        {pendingInstitutions.map((item) => (
                          <>
                            <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                              <td className="py-3 pr-4">
                                <div className="font-medium text-slate-800">{item.name}</div>
                                <div className="font-mono text-xs text-slate-400">{item.code}</div>
                              </td>
                              <td className="py-3 pr-4 text-slate-700">{item.official_email}</td>
                              <td className="py-3 pr-4 text-slate-500">{new Date(item.created_at).toLocaleDateString()}</td>
                              <td className="py-3 pr-4">
                                <div className="flex gap-2">
                                  <button className="btn btn-primary text-sm" type="button" onClick={() => void handleApprove(item.id)}>
                                    Approve
                                  </button>
                                  <button className="btn btn-outline text-sm" type="button" onClick={() => setInlineAction({ type: "suspend", institutionId: item.id, institutionName: item.name })}>
                                    Reject
                                  </button>
                                </div>
                              </td>
                            </tr>
                            <InlineConfirm item={item} />
                          </>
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
                        </tr>
                      </thead>
                      <tbody>
                        {approvedInstitutions.map((item) => (
                          <>
                            <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                              <td className="py-3 pr-4">
                                <div className="font-medium text-slate-800">{item.name}</div>
                                <div className="font-mono text-xs text-slate-400">{item.code}</div>
                              </td>
                              <td className="py-3 pr-4 text-slate-700">{item.official_email}</td>
                              <td className="py-3 pr-4"><StatusBadge status="VALID" /></td>
                              <td className="py-3 pr-4">
                                <button className="btn btn-outline text-sm" type="button" onClick={() => setInlineAction({ type: "suspend", institutionId: item.id, institutionName: item.name })}>
                                  Suspend
                                </button>
                              </td>
                            </tr>
                            <InlineConfirm item={item} />
                          </>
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
                        </tr>
                      </thead>
                      <tbody>
                        {suspendedInstitutions.map((item) => (
                          <>
                            <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                              <td className="py-3 pr-4">
                                <div className="font-medium text-slate-800">{item.name}</div>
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
                            </tr>
                            <InlineConfirm item={item} />
                          </>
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
    </div>
  );
}
