"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import FormMessage from "@/components/form/FormMessage";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { isSuperAdmin, resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import {
  approveInstitution,
  createInstitutionUser,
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

type Stats = {
  institutions: { total: number; pending: number; approved: number; suspended: number };
  documents: { total: number; active: number; revoked: number };
  verifications: { total: number; verified: number; not_found: number };
  recent_verifications: { document_id: string; outcome: string; ip: string; checked_at: string }[];
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

const INSTITUTION_ROLES = [
  { value: "institution_admin", label: "Institution Admin" },
  { value: "registrar", label: "Registrar" },
  { value: "auditor", label: "Auditor" },
] as const;

export default function AdminPage() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [pendingInstitutions, setPendingInstitutions] = useState<InstitutionRecord[]>([]);
  const [approvedInstitutions, setApprovedInstitutions] = useState<InstitutionRecord[]>([]);
  const [suspendedInstitutions, setSuspendedInstitutions] = useState<InstitutionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditOffset, setAuditOffset] = useState(0);
  const AUDIT_LIMIT = 50;
  const [creatingUser, setCreatingUser] = useState(false);
  const [selectedInstitutionId, setSelectedInstitutionId] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<(typeof INSTITUTION_ROLES)[number]["value"]>("institution_admin");

  async function loadAdminData() {
    setLoading(true);
    setError(null);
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
        listAuditLogs(50, auditOffset),
      ]);
      setPendingInstitutions(pending);
      setApprovedInstitutions(approved);
      setSuspendedInstitutions(suspended);
      setAuditLogs(logsPage.items);
      setAuditTotal(logsPage.total);
      if (statsRes.success) setStats(statsRes.data);
      if (!selectedInstitutionId && approved.length > 0) {
        setSelectedInstitutionId(approved[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAdminData();
  }, []);

  async function handleApprove(institutionId: string) {
    setMessage(null);
    setError(null);
    try {
      await approveInstitution(institutionId);
      setMessage("Institution approved successfully.");
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to approve institution.");
    }
  }

  async function handleSuspend(institutionId: string, institutionName: string) {
    if (!window.confirm(`Are you sure you want to suspend "${institutionName}"? Their users will lose access immediately.`)) return;
    setMessage(null);
    setError(null);
    try {
      await suspendInstitution(institutionId);
      setMessage("Institution suspended successfully.");
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to suspend institution.");
    }
  }

  async function handleReactivate(institutionId: string, institutionName: string) {
    if (!window.confirm(`Reactivate "${institutionName}"? They will regain full access.`)) return;
    setMessage(null);
    setError(null);
    try {
      await reactivateInstitution(institutionId);
      setMessage("Institution reactivated successfully.");
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reactivate institution.");
    }
  }

  async function handleCreateUser(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreatingUser(true);
    setMessage(null);
    setError(null);
    if (newUserPassword.length < 8) {
      setError("Password must be at least 8 characters.");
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
      setMessage(`✅ User created — Email: ${result.email} | Role: ${result.role} | Password: ${newUserPassword} — Share these credentials with the institution securely.`);
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserRole("institution_admin");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create institution user.");
    } finally {
      setCreatingUser(false);
    }
  }

  return (
    <div className="container-page">
      <div className="mx-auto max-w-6xl space-y-6">

        <div className="card">
          <PageHeader
            title="Admin Console"
            subtitle="Review institution onboarding, approve trusted issuers, and create institution user accounts."
          />
          {!loading && currentUser && (
            <div className="mt-4 flex flex-wrap gap-3 text-sm text-slate-600">
              <span className="rounded-full bg-slate-100 px-3 py-1 font-medium uppercase tracking-wide">
                {currentUser.role.replace("_", " ")}
              </span>
              <Link href="/verify" className="text-brand-700 underline">
                Public Verify Page
              </Link>
            </div>
          )}
          {loading && <p className="mt-4 text-sm text-slate-600">Loading admin console...</p>}
          {fatalError && <div className="mt-4"><FormMessage message={fatalError} variant="error" /></div>}
          {message && <div className="mt-4"><FormMessage message={message} variant="success" /></div>}
          {error && <div className="mt-4"><FormMessage message={error} variant="error" /></div>}
        </div>

        {!loading && !fatalError && (
          <>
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
                        <th className="py-3 pr-4 text-left font-medium">IP Address</th>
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

            <div className="card">
              <PageHeader title="Audit Logs" subtitle="Recent administrative and document actions recorded by the platform." />
              {auditLogs.length === 0 ? (
                <p className="mt-4 text-sm text-slate-600">No audit log entries yet.</p>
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
                          <td className="py-3 pr-4 text-slate-600">{new Date(log.created_at).toLocaleString()}</td>
                          <td className="py-3 pr-4">
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                              {log.action}
                            </span>
                          </td>
                          <td className="py-3 pr-4 text-slate-700">{log.actor_role || "system"}</td>
                          <td className="py-3 pr-4 text-slate-700">
                            <div>{log.target_type}</div>
                            {log.target_id && <div className="font-mono text-xs text-slate-400">{log.target_id}</div>}
                          </td>
                          <td className="py-3 pr-4 font-mono text-xs text-slate-400">
                            {log.chain_hash ? `${log.chain_hash.slice(0, 12)}...` : "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
                  <span>{auditTotal} total entries</span>
                  <div className="flex gap-2">
                    <button
                      className="btn btn-outline text-xs"
                      disabled={auditOffset === 0}
                      onClick={() => { setAuditOffset(Math.max(0, auditOffset - AUDIT_LIMIT)); void loadAdminData(); }}
                    >← Previous</button>
                    <button
                      className="btn btn-outline text-xs"
                      disabled={auditOffset + AUDIT_LIMIT >= auditTotal}
                      onClick={() => { setAuditOffset(auditOffset + AUDIT_LIMIT); void loadAdminData(); }}
                    >Next →</button>
                  </div>
                </div>
                </>
              )}
            </div>

            <div className="card">
              <PageHeader title="Pending Institutions" subtitle="Institutions waiting for your approval before they can register documents." />
              {pendingInstitutions.length === 0 ? (
                <p className="mt-4 text-sm text-slate-600">No pending institutions right now.</p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-3 pr-4 font-medium">Institution</th>
                        <th className="py-3 pr-4 font-medium">Code</th>
                        <th className="py-3 pr-4 font-medium">Email</th>
                        <th className="py-3 pr-4 font-medium">Created</th>
                        <th className="py-3 pr-4 font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingInstitutions.map((item) => (
                        <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                          <td className="py-3 pr-4 text-slate-800">{item.name}</td>
                          <td className="py-3 pr-4 font-mono text-xs text-slate-700">{item.code}</td>
                          <td className="py-3 pr-4 text-slate-700">{item.official_email}</td>
                          <td className="py-3 pr-4 text-slate-600">{new Date(item.created_at).toLocaleDateString()}</td>
                          <td className="py-3 pr-4">
                            <div className="flex gap-2">
                              <button className="btn btn-primary" type="button" onClick={() => void handleApprove(item.id)}>
                                Approve
                              </button>
                              <button className="btn btn-outline" type="button" onClick={() => void handleSuspend(item.id, item.name)}>
                                Suspend
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <PageHeader title="Approved Institutions" subtitle="Institutions currently trusted to issue verified documents." />
              {approvedInstitutions.length === 0 ? (
                <p className="mt-4 text-sm text-slate-600">No approved institutions yet.</p>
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
                        <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                          <td className="py-3 pr-4 text-slate-800">
                            <div className="font-medium">{item.name}</div>
                            <div className="font-mono text-xs text-slate-500">{item.code}</div>
                          </td>
                          <td className="py-3 pr-4 text-slate-700">{item.official_email}</td>
                          <td className="py-3 pr-4">
                            <StatusBadge status="VALID" />
                          </td>
                          <td className="py-3 pr-4">
                            <button className="btn btn-outline" type="button" onClick={() => void handleSuspend(item.id, item.name)}>
                              Suspend
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <PageHeader title="Suspended Institutions" subtitle="Institutions currently suspended. You can reactivate them at any time." />
              {suspendedInstitutions.length === 0 ? (
                <p className="mt-4 text-sm text-slate-600">No suspended institutions.</p>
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
                        <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                          <td className="py-3 pr-4 text-slate-800">
                            <div className="font-medium">{item.name}</div>
                            <div className="font-mono text-xs text-slate-500">{item.code}</div>
                          </td>
                          <td className="py-3 pr-4 text-slate-700">{item.official_email}</td>
                          <td className="py-3 pr-4">
                            <button className="btn btn-primary" type="button" onClick={() => void handleReactivate(item.id, item.name)}>
                              Reactivate
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <PageHeader title="Create Institution User" subtitle="Provision an approved institution account with the right role." />
              <form className="mt-4 space-y-4" onSubmit={handleCreateUser}>
                <div>
                  <label className="mb-1 block text-sm font-medium">Institution</label>
                  <select
                    className="input"
                    value={selectedInstitutionId}
                    onChange={(event) => setSelectedInstitutionId(event.target.value)}
                    required
                  >
                    {approvedInstitutions.length === 0 ? (
                      <option value="">No approved institutions available</option>
                    ) : (
                      approvedInstitutions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} ({item.code})
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <TextField
                  label="Official User Email"
                  type="email"
                  value={newUserEmail}
                  onChange={setNewUserEmail}
                  required
                />
                <TextField
                  label="Temporary Password"
                  type="password"
                  value={newUserPassword}
                  onChange={setNewUserPassword}
                  required
                />
                <p className="-mt-2 text-xs text-slate-400">Minimum 8 characters. Share this with the institution securely.</p>
                <div>
                  <label className="mb-1 block text-sm font-medium">Role</label>
                  <select
                    className="input"
                    value={newUserRole}
                    onChange={(event) => setNewUserRole(event.target.value as (typeof INSTITUTION_ROLES)[number]["value"])}
                  >
                    {INSTITUTION_ROLES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>
                <SubmitButton
                  label="Create Institution User"
                  loadingLabel="Creating user..."
                  isLoading={creatingUser}
                  className="w-full"
                />
              </form>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
