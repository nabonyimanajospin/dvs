"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import ConfirmDialog from "@/components/ConfirmDialog";
import { TableSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { showToast } from "@/lib/toast";

type InstitutionUser = {
  id: string;
  email: string;
  role: string;
  is_active: boolean;
  created_at: string;
};

export default function InstitutionUsersPage() {
  const router = useRouter();
  const { user: currentUser } = useDashboardAuth();
  const [users, setUsers] = useState<InstitutionUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<{ email: string; password: string } | null>(null);
  const [toggleTarget, setToggleTarget] = useState<{ id: string; email: string; active: boolean } | null>(null);
  const [resetTarget, setResetTarget] = useState<{ id: string; email: string } | null>(null);

  async function loadUsers() {
    setLoading(true);
    if (currentUser.role !== "institution_admin") {
      router.replace("/dashboard");
      return;
    }
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<InstitutionUser[]>>("/institutions/users");
      if (res.success) setUsers(res.data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load users.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, [currentUser.role, router]);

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
      const res = await apiFetchWithAuth<ApiEnvelope<{ temp_password: string }>>(`/institutions/users/${userId}/reset-password`, { method: "POST" });
      if (res.success) {
        setTempPassword({ email, password: res.data.temp_password });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed.", "error");
    } finally {
      setResettingId(null);
    }
  }

  const ROLE_COLORS: Record<string, string> = {
    institution_admin: "bg-brand-100 text-brand-800",
    registrar: "bg-blue-100 text-blue-800",
    auditor: "bg-purple-100 text-purple-800",
  };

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

        <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-700">
          To create a new user for your institution, contact the DVS Super Admin. They will provision the account and share the temporary password with you.
        </div>
        <div className="mt-2 rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs text-amber-700">
          ⚠️ When you reset a password, the temporary password is displayed once on screen. It is never stored in plaintext. Share it with the user through a secure channel (in person, encrypted message) — never by email or public chat.
        </div>

        {loading && <div className="mt-6"><TableSkeleton rows={4} /></div>}

        {!loading && users.length === 0 && (
          <p className="mt-6 text-sm text-slate-500">No users found for your institution.</p>
        )}

        {!loading && users.length > 0 && (
          <div className="mt-6 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 pr-4 font-medium">Email</th>
                  <th className="py-3 pr-4 font-medium">Role</th>
                  <th className="py-3 pr-4 font-medium">Status</th>
                  <th className="py-3 pr-4 font-medium">Joined</th>
                  <th className="py-3 pr-4 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-slate-100 last:border-b-0">
                    <td className="py-3 pr-4 text-slate-800">{u.email}</td>
                    <td className="py-3 pr-4">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ROLE_COLORS[u.role] ?? "bg-slate-100 text-slate-700"}`}>
                        {u.role.replace("_", " ")}
                      </span>
                    </td>
                    <td className="py-3 pr-4">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${u.is_active ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}>
                        {u.is_active ? "Active" : "Disabled"}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-slate-500">{new Date(u.created_at).toLocaleDateString()}</td>
                    <td className="py-3 pr-4">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={`btn text-xs ${u.is_active ? "btn-outline border-red-300 text-red-600 hover:bg-red-50" : "btn-outline border-green-300 text-green-600 hover:bg-green-50"}`}
                          disabled={togglingId === u.id}
                          onClick={() => setToggleTarget({ id: u.id, email: u.email, active: u.is_active })}
                        >
                          {togglingId === u.id ? "..." : u.is_active ? "Disable" : "Enable"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline text-xs"
                          disabled={resettingId === u.id}
                          onClick={() => setResetTarget({ id: u.id, email: u.email })}
                        >
                          {resettingId === u.id ? "Resetting..." : "Reset Password"}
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

      {/* Temp password modal */}
      {tempPassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="card w-full max-w-sm space-y-4 shadow-2xl text-center">
            <div className="text-3xl">🔑</div>
            <h3 className="text-lg font-bold text-slate-900">Password Reset</h3>
            <p className="text-sm text-slate-600">
              Temporary password for <span className="font-semibold">{tempPassword.email}</span>:
            </p>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="font-mono text-2xl font-bold tracking-widest text-amber-900">{tempPassword.password}</p>
              <p className="mt-2 text-xs text-amber-700">
                Share this with the user securely. They should change it immediately after logging in.
                <strong> It will not be shown again.</strong>
              </p>
            </div>
            <button
              className="btn btn-primary w-full"
              type="button"
              onClick={() => setTempPassword(null)}
            >
              I have noted the password
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
