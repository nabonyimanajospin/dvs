"use client";

import { useMemo, useState } from "react";

import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import { adminResetUserPassword } from "@/lib/services/admin";
import { showToast } from "@/lib/toast";

type PlatformUser = {
  id: string;
  email: string;
  role: string;
  institution_name: string | null;
  is_active: boolean;
  created_at: string;
};

type AdminManageUsersTabProps = {
  users: PlatformUser[];
  loading: boolean;
  togglingUserId: string | null;
  onToggleUser: (userId: string, currentlyActive: boolean) => void;
};

// Maps role to a badge CSS class defined in globals.css
function roleBadgeClass(role: string): string {
  if (role === "super_admin") return "badge badge-purple";
  if (role === "institution_admin") return "badge badge-blue";
  if (role === "registrar") return "badge badge-slate";
  if (role === "auditor") return "badge badge-amber";
  if (role === "student") return "badge badge-green";
  return "badge badge-slate";
}

function roleLabel(role: string): string {
  return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function AdminManageUsersTab({
  users,
  loading,
  togglingUserId,
  onToggleUser,
}: AdminManageUsersTabProps) {
  const [search, setSearch] = useState("");
  const [filterRole, setFilterRole] = useState("");
  const [filterStatus, setFilterStatus] = useState<"" | "active" | "disabled">("");

  const allRoles = useMemo(
    () => Array.from(new Set(users.map((u) => u.role))).sort(),
    [users]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (q && !u.email.toLowerCase().includes(q) && !(u.institution_name ?? "").toLowerCase().includes(q)) return false;
      if (filterRole && u.role !== filterRole) return false;
      if (filterStatus === "active" && !u.is_active) return false;
      if (filterStatus === "disabled" && u.is_active) return false;
      return true;
    });
  }, [users, search, filterRole, filterStatus]);

  return (
    <div className="card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title="All Platform Users"
          subtitle="Every user account across all institutions on DDVS."
        />
        {!loading && (
          <span className="badge badge-slate shrink-0">{users.length} total</span>
        )}
      </div>

      {loading && (
        <div className="mt-4">
          <TableSkeleton rows={5} />
        </div>
      )}

      {!loading && (
        <>
          {/* Search + filter bar */}
          <div className="mt-4 flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <div className="pointer-events-none absolute inset-y-0 left-3 flex items-center" aria-hidden>
                <svg className="h-4 w-4 text-slate-400" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM2 9a7 7 0 1 1 12.452 4.391l3.328 3.329a.75.75 0 1 1-1.06 1.06l-3.329-3.328A7 7 0 0 1 2 9z" clipRule="evenodd" />
                </svg>
              </div>
              <input
                className="input pl-9 text-sm"
                placeholder="Search by email or institution…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search users"
              />
            </div>
            {allRoles.length > 1 && (
              <select
                className="input max-w-[180px] py-2 text-sm"
                value={filterRole}
                onChange={(e) => setFilterRole(e.target.value)}
                aria-label="Filter by role"
              >
                <option value="">All roles</option>
                {allRoles.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r)}
                  </option>
                ))}
              </select>
            )}
            <select
              className="input max-w-[160px] py-2 text-sm"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as "" | "active" | "disabled")}
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              <option value="active">Active only</option>
              <option value="disabled">Disabled only</option>
            </select>
            {(search || filterRole || filterStatus) && (
              <button
                type="button"
                onClick={() => { setSearch(""); setFilterRole(""); setFilterStatus(""); }}
                className="text-xs text-slate-400 underline hover:text-slate-600"
              >
                Clear filters
              </button>
            )}
          </div>

          {/* Result count */}
          {(search || filterRole || filterStatus) && (
            <p className="mt-2 text-xs text-slate-500">
              {filtered.length} of {users.length} users
            </p>
          )}

          {/* Empty state */}
          {filtered.length === 0 && (
            <div className="flex flex-col items-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400" aria-hidden>
                <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0zM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                </svg>
              </div>
              <p className="mt-3 text-sm font-medium text-slate-600">
                {users.length === 0 ? "No users yet" : "No users match your filters"}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {users.length === 0
                  ? "Users will appear here once institutions are approved and staff accounts are created."
                  : "Try clearing your search or changing the role/status filter."}
              </p>
            </div>
          )}

          {/* Table */}
          {filtered.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Institution</th>
                    <th>Status</th>
                    <th>Joined</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((u) => (
                    <tr key={u.id}>
                      <td className="font-medium text-slate-800 max-w-[220px] truncate" title={u.email}>
                        {u.email}
                      </td>
                      <td>
                        <span className={roleBadgeClass(u.role)}>
                          {roleLabel(u.role)}
                        </span>
                      </td>
                      <td className="text-slate-600 text-xs">
                        {u.institution_name ?? <span className="text-slate-400">—</span>}
                      </td>
                      <td>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                            u.is_active
                              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                              : "bg-red-50 text-red-700 ring-1 ring-red-200"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${u.is_active ? "bg-emerald-500" : "bg-red-400"}`}
                            aria-hidden
                          />
                          {u.is_active ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="text-slate-500 text-xs whitespace-nowrap">
                        {new Date(u.created_at).toLocaleDateString()}
                      </td>
                      <td>
                        {u.role !== "super_admin" && (
                          <div className="flex items-center gap-2">
                            {togglingUserId === u.id ? (
                              <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                                <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                                </svg>
                                Updating…
                              </span>
                            ) : (
                              <button
                                type="button"
                                className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                  u.is_active
                                    ? "border-red-300 text-red-600 hover:bg-red-50"
                                    : "border-emerald-300 text-emerald-600 hover:bg-emerald-50"
                                }`}
                                onClick={() => onToggleUser(u.id, u.is_active)}
                              >
                                {u.is_active ? "Disable" : "Enable"}
                              </button>
                            )}
                            <button
                              type="button"
                              className="rounded-md border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-50 transition-colors"
                              onClick={() => setResetModal({ userId: u.id, email: u.email, newPassword: "", submitting: false })}
                            >
                              Reset Password
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Reset Password Modal */}
      {resetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4 border border-amber-200">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Reset Password</h3>
                <p className="text-xs text-slate-500 mt-0.5">{resetModal.email}</p>
              </div>
              <button type="button" onClick={() => setResetModal(null)} className="text-slate-400 hover:text-slate-600 font-bold text-lg leading-none">✕</button>
            </div>
            <p className="text-xs text-slate-600">
              Set a new temporary password for this user. Their existing sessions will be revoked immediately. Share the new password securely — they should change it on next login.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">New Temporary Password *</label>
              <input
                type="password"
                className="input text-sm w-full"
                placeholder="Minimum 8 characters"
                value={resetModal.newPassword}
                onChange={(e) => setResetModal({ ...resetModal, newPassword: e.target.value })}
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                className="btn btn-outline text-xs"
                disabled={resetModal.submitting}
                onClick={() => setResetModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary text-xs bg-amber-600 hover:bg-amber-700 border-none"
                disabled={resetModal.submitting || resetModal.newPassword.length < 8}
                onClick={async () => {
                  setResetModal({ ...resetModal, submitting: true });
                  try {
                    await adminResetUserPassword(resetModal.userId, resetModal.newPassword);
                    showToast(`Password reset for ${resetModal.email}. Share the new password securely.`, "success");
                    setResetModal(null);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : "Failed to reset password", "error");
                    setResetModal({ ...resetModal, submitting: false });
                  }
                }}
              >
                {resetModal.submitting ? "Resetting…" : "Set New Password"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
