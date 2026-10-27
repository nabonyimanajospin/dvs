"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import PermissionMatrix from "@/components/dashboard/PermissionMatrix";
import ConfirmDialog from "@/components/ConfirmDialog";
import ActionMenu from "@/components/dashboard/ActionMenu";
import { TableSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { getEffectiveRole } from "@/lib/services/auth";
import { showToast } from "@/lib/toast";

type InstitutionUser = {
  id: string;
  email: string;
  role: string;
  is_active: boolean;
  is_primary_admin?: boolean;
  created_at: string;
};

type DelegationRow = {
  id: string;
  grantee_user_id: string;
  grantor_user_id: string;
  expires_at: string;
  created_at: string;
};

type UsersPayload = {
  users: InstitutionUser[];
  delegations: DelegationRow[];
  actor_is_primary_admin: boolean;
};

/** A date and time in the form a browser's datetime-local box wants (local time, to the minute). */
function toLocalInput(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export default function InstitutionUsersPage() {
  const router = useRouter();
  const { user: currentUser } = useDashboardAuth();
  const effectiveRole = getEffectiveRole(currentUser);
  const [users, setUsers] = useState<InstitutionUser[]>([]);
  const [delegations, setDelegations] = useState<DelegationRow[]>([]);
  const [actorIsPrimary, setActorIsPrimary] = useState(false);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<"registrar" | "auditor">("registrar");
  const [delegateUserId, setDelegateUserId] = useState("");
  const [delegateExpires, setDelegateExpires] = useState("");
  const [granting, setGranting] = useState(false);
  const [resetEmailedTo, setResetEmailedTo] = useState<string | null>(null);
  const [toggleTarget, setToggleTarget] = useState<{ id: string; email: string; active: boolean } | null>(null);
  const [resetTarget, setResetTarget] = useState<{ id: string; email: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ id: string; email: string } | null>(null);
  const [roleTarget, setRoleTarget] = useState<{ id: string; email: string; role: string } | null>(null);

  async function loadUsers() {
    setLoading(true);
    if (effectiveRole !== "institution_admin") {
      router.replace("/dashboard");
      return;
    }
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<UsersPayload>>("/institutions/users");
      if (res.success) {
        setUsers(res.data.users);
        setDelegations(res.data.delegations);
        setActorIsPrimary(Boolean(res.data.actor_is_primary_admin));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load users.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, [effectiveRole, router]);

  async function handleToggle(userId: string, email: string, currentlyActive: boolean) {
    setTogglingId(userId);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/institutions/users/${userId}/toggle`, { method: "POST" });
      if (res.success) {
        showToast(currentlyActive ? `${email} disabled.` : `${email} enabled.`, "success");
        await loadUsers();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed.", "error");
    } finally {
      setTogglingId(null);
    }
  }

  async function handleResetPassword(userId: string, email: string) {
    setResettingId(userId);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string; message?: string; email_sent?: boolean }>>(
        `/institutions/users/${userId}/reset-password`,
        { method: "POST" },
      );
      if (res.success) {
        if (res.data.email_sent === false) {
          // The password changed but the email did not go out: say so, and do not show the "emailed" confirmation.
          showToast(res.data.message || "The password was reset but the email could not be sent.", "error");
        } else {
          setResetEmailedTo(email);
          showToast("A temporary password has been emailed to the user.", "success");
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed.", "error");
    } finally {
      setResettingId(null);
    }
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string; message?: string; email_sent?: boolean }>>("/institutions/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newEmail.trim(), role: newRole }),
      });
      if (res.success) {
        showToast(
          res.data.message || "User created. Temporary password emailed.",
          res.data.email_sent === false ? "error" : "success",
        );
        setNewEmail("");
        setNewRole("registrar");
        await loadUsers();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to create user.", "error");
    } finally {
      setCreating(false);
    }
  }

  async function handleSoftRemove(userId: string, email: string) {
    setRemovingId(userId);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
        `/institutions/users/${userId}/soft-delete`,
        { method: "POST" },
      );
      if (res.success) {
        showToast(`${email} removed.`, "success");
        await loadUsers();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed.", "error");
    } finally {
      setRemovingId(null);
    }
  }

  async function handleRoleChange(userId: string, role: string) {
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
        `/institutions/users/${userId}/role`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role }),
        },
      );
      if (res.success) {
        showToast("Role updated.", "success");
        await loadUsers();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed.", "error");
    }
  }

  async function handleGrantDelegation(e: FormEvent) {
    e.preventDefault();
    if (!delegateUserId || !delegateExpires) return;
    setGranting(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>("/institutions/users/delegations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grantee_user_id: delegateUserId,
          expires_at: new Date(delegateExpires).toISOString(),
        }),
      });
      if (res.success) {
        showToast("Temporary admin access granted.", "success");
        setDelegateUserId("");
        setDelegateExpires("");
        await loadUsers();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to grant access.", "error");
    } finally {
      setGranting(false);
    }
  }

  async function handleRevokeDelegation(id: string) {
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
        `/institutions/users/delegations/${id}/revoke`,
        { method: "POST" },
      );
      if (res.success) {
        showToast("Delegation revoked.", "success");
        await loadUsers();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed.", "error");
    }
  }

  const ROLE_LABEL: Record<string, string> = {
    institution_admin: "Administrator",
    registrar: "Registrar",
    auditor: "Auditor",
  };
  const ROLE_COLORS: Record<string, string> = {
    institution_admin: "bg-brand-100 text-brand-800",
    registrar: "bg-blue-100 text-blue-800",
    auditor: "bg-purple-100 text-purple-800",
  };

  const delegateCandidates = users.filter(
    (u) => u.is_active && (u.role === "registrar" || u.role === "auditor"),
  );
  const emailById = Object.fromEntries(users.map((u) => [u.id, u.email]));

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-4xl">
        <PageHeader
          title="Institution Users"
          subtitle="Manage your institution's user accounts — registrars, auditors, and admins."
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/dashboard" className="btn btn-outline">Back to Dashboard</Link>
        </div>

        <form onSubmit={handleCreate} className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm font-semibold text-slate-800">Create registrar or auditor</p>
          <p className="text-xs text-slate-600">
            Permanent institution admins are still created by the DVS Super Admin. A temporary password is emailed to the new user.
          </p>
          <div className="flex flex-wrap gap-3">
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="user@institution.rw"
              className="input min-w-[220px] flex-1"
            />
            <select
              className="input w-auto"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as "registrar" | "auditor")}
            >
              <option value="registrar">Registrar</option>
              <option value="auditor">Auditor</option>
            </select>
            <button type="submit" className="btn btn-primary" disabled={creating}>
              {creating ? "Creating..." : "Create user"}
            </button>
          </div>
        </form>

        <div className="mt-2 rounded-lg border border-amber-100 bg-amber-50 p-3 text-xs text-amber-700">
          When you reset a password, a temporary password is emailed to that user. It is never returned in this browser or stored in plaintext. Ask them to sign in and change it immediately.
        </div>

        {actorIsPrimary && (
          <form onSubmit={handleGrantDelegation} className="mt-4 space-y-3 rounded-lg border border-slate-200 p-4">
            <div>
              <p className="text-sm font-semibold text-slate-800">Temporary admin access</p>
              <p className="mt-0.5 text-xs text-slate-600">
                Lend a registrar or auditor administrator powers for a short time (up to 30 days), for example while you are away. They lose them automatically
                on the date you choose, and you can take them back at any moment. Only the primary administrator can do this.
              </p>
            </div>
            {delegateCandidates.length === 0 ? (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                There is nobody to lend access to yet. Create a registrar or auditor above first.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="delegate-user" className="mb-1 block text-xs font-semibold text-slate-700">Who gets the powers?</label>
                    <select id="delegate-user" className="input w-full" value={delegateUserId} onChange={(e) => setDelegateUserId(e.target.value)} required>
                      <option value="">Choose a person…</option>
                      {delegateCandidates.map((u) => (
                        <option key={u.id} value={u.id}>{u.email} ({ROLE_LABEL[u.role] ?? u.role})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="delegate-until" className="mb-1 block text-xs font-semibold text-slate-700">Until when?</label>
                    <input
                      id="delegate-until"
                      type="datetime-local"
                      className="input w-full"
                      value={delegateExpires}
                      min={toLocalInput(new Date())}
                      max={toLocalInput(new Date(Date.now() + 30 * 86_400_000))}
                      onChange={(e) => setDelegateExpires(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-500">Quick choice:</span>
                  {[
                    ["1 day", 1],
                    ["1 week", 7],
                    ["30 days", 30],
                  ].map(([label, days]) => (
                    <button
                      key={label}
                      type="button"
                      className="rounded-full border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:border-brand-400 hover:text-brand-700"
                      onClick={() => setDelegateExpires(toLocalInput(new Date(Date.now() + Number(days) * 86_400_000 - 60_000)))}
                    >
                      {label}
                    </button>
                  ))}
                  <button type="submit" className="btn btn-primary ml-auto" disabled={granting || !delegateUserId || !delegateExpires}>
                    {granting ? "Granting..." : "Grant temporary access"}
                  </button>
                </div>
              </>
            )}
            {delegations.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Currently lent</p>
                <ul className="space-y-2 text-sm text-slate-700">
                  {delegations.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 break-words">
                        <strong>{emailById[d.grantee_user_id] || "A user"}</strong> until {new Date(d.expires_at).toLocaleString()}
                      </span>
                      <button type="button" className="btn btn-outline text-xs" onClick={() => void handleRevokeDelegation(d.id)}>
                        Take back now
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </form>
        )}

        {loading && <div className="mt-6"><TableSkeleton rows={4} /></div>}

        {!loading && users.length === 0 && (
          <p className="mt-6 text-sm text-slate-500">No users found for your institution.</p>
        )}

        {!loading && users.length > 0 && (
          <div className="mt-6 overflow-x-auto">
            <table className="table-stack min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 pr-4 font-medium">Person</th>
                  <th className="py-3 pr-4 font-medium">Role</th>
                  <th className="py-3 pr-4 font-medium">Status</th>
                  <th className="py-3 pr-4 font-medium">Joined</th>
                  <th className="relative py-3 text-right font-medium"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const isYou = u.id === currentUser.id;
                  const menu = [
                    ...(!u.is_primary_admin
                      ? [{ label: u.is_active ? "Disable account" : "Enable account", danger: u.is_active, disabled: togglingId === u.id, onSelect: () => setToggleTarget({ id: u.id, email: u.email, active: u.is_active }) }]
                      : []),
                    ...(!u.is_primary_admin && u.role !== "institution_admin"
                      ? [{ label: "Change role", onSelect: () => setRoleTarget({ id: u.id, email: u.email, role: u.role }) }]
                      : []),
                    ...(!u.is_primary_admin
                      ? [{ label: "Remove from institution", danger: true, disabled: removingId === u.id, onSelect: () => setRemoveTarget({ id: u.id, email: u.email }) }]
                      : []),
                  ];
                  return (
                    <tr key={u.id} className="border-b border-slate-100 last:border-b-0">
                      <td data-label="Person" className="py-3 pr-4 text-slate-800">
                        <span className="break-all">{u.email}</span>
                        {u.is_primary_admin && <span className="ml-2 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-600">Primary</span>}
                        {isYou && <span className="ml-2 whitespace-nowrap rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-brand-700">You</span>}
                      </td>
                      <td data-label="Role" className="py-3 pr-4">
                        <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${ROLE_COLORS[u.role] ?? "bg-slate-100 text-slate-700"}`}>
                          {ROLE_LABEL[u.role] ?? u.role.replace("_", " ")}
                        </span>
                      </td>
                      <td data-label="Status" className="py-3 pr-4">
                        <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${u.is_active ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}>
                          {u.is_active ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td data-label="Joined" className="py-3 pr-4 text-slate-500">{new Date(u.created_at).toLocaleDateString()}</td>
                      <td data-label="" className="py-3">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            className="btn btn-outline whitespace-nowrap text-xs"
                            disabled={resettingId === u.id}
                            onClick={() => setResetTarget({ id: u.id, email: u.email })}
                          >
                            {resettingId === u.id ? "Resetting…" : "Reset password"}
                          </button>
                          <ActionMenu label={`More actions for ${u.email}`} items={menu} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <PermissionMatrix />
      </div>

      <ConfirmDialog
        open={toggleTarget !== null}
        title={toggleTarget?.active ? "Disable User" : "Enable User"}
        message={
          toggleTarget?.active
            ? `Disable ${toggleTarget.email}? They will not be able to log in until re-enabled.`
            : `Re-enable ${toggleTarget?.email}? They will be able to log in again.`
        }
        confirmLabel={toggleTarget?.active ? "Disable" : "Enable"}
        danger={toggleTarget?.active ?? false}
        onCancel={() => setToggleTarget(null)}
        onConfirm={() => {
          if (!toggleTarget) return;
          void handleToggle(toggleTarget.id, toggleTarget.email, toggleTarget.active);
          setToggleTarget(null);
        }}
      />

      <ConfirmDialog
        open={resetTarget !== null}
        title="Reset Password"
        message={`Generate a new temporary password for ${resetTarget?.email}? The current password will stop working immediately.`}
        confirmLabel="Reset Password"
        onCancel={() => setResetTarget(null)}
        onConfirm={() => {
          if (!resetTarget) return;
          void handleResetPassword(resetTarget.id, resetTarget.email);
          setResetTarget(null);
        }}
      />

      <ConfirmDialog
        open={removeTarget !== null}
        title="Remove User"
        message={`Soft-remove ${removeTarget?.email}? They will lose access. History is retained. Primary admins can only be removed by a super admin.`}
        confirmLabel="Remove"
        danger
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (!removeTarget) return;
          void handleSoftRemove(removeTarget.id, removeTarget.email);
          setRemoveTarget(null);
        }}
      />

      {roleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="card w-full max-w-sm space-y-4 shadow-lg">
            <h3 className="text-lg font-bold text-slate-900">Change role</h3>
            <p className="text-sm text-slate-600">{roleTarget.email}</p>
            <select
              className="input w-full"
              value={roleTarget.role === "auditor" ? "auditor" : "registrar"}
              onChange={(e) => setRoleTarget({ ...roleTarget, role: e.target.value })}
            >
              <option value="registrar">Registrar</option>
              <option value="auditor">Auditor</option>
            </select>
            <div className="flex gap-2">
              <button type="button" className="btn btn-outline flex-1" onClick={() => setRoleTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary flex-1"
                onClick={() => {
                  void handleRoleChange(roleTarget.id, roleTarget.role);
                  setRoleTarget(null);
                }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {resetEmailedTo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="card w-full max-w-sm space-y-4 shadow-lg text-center">
            <h3 className="text-lg font-bold text-slate-900">Password reset emailed</h3>
            <p className="text-sm text-slate-600">
              A temporary password was sent to{" "}
              <span className="font-semibold">{resetEmailedTo}</span>. They should sign in and change it right away.
            </p>
            <button
              className="btn btn-primary w-full"
              type="button"
              onClick={() => setResetEmailedTo(null)}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
