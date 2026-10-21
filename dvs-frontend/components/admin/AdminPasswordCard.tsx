"use client";

import { FormEvent, useState } from "react";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { changePasswordSchema } from "@/lib/schemas/auth";
import { useSessionUser } from "@/lib/session-user";
import { showToast } from "@/lib/toast";

/**
 * Change the signed-in platform administrator's own password. After a break-glass reset the account carries a temporary
 * password and this card says so, because the temporary password must not be kept.
 */
export default function AdminPasswordCard() {
  const { user, refreshUser } = useSessionUser();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const temporary = Boolean(user?.must_change_password);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = changePasswordSchema.safeParse({ current_password: current, new_password: next, confirm_password: confirm });
    if (!parsed.success) {
      showToast(parsed.error.issues[0]?.message ?? "Check the password fields.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>("/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: parsed.data.current_password, new_password: parsed.data.new_password }),
      });
      if (!res.success) throw new Error(res.error?.message || "The password could not be changed.");
      showToast("Password changed. Other devices were signed out.", "success");
      setCurrent("");
      setNext("");
      setConfirm("");
      await refreshUser();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "The password could not be changed.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`card space-y-3 ${temporary ? "border-amber-300 bg-amber-50" : ""}`}>
      <h2 className="text-lg font-bold text-slate-900">Your password</h2>
      {temporary ? (
        <p role="alert" className="text-sm font-medium text-amber-900">
          You are signed in with a temporary password. Choose your own now, before doing anything else.
        </p>
      ) : (
        <p className="text-sm text-slate-600">Change the password you use to sign in to the platform console. Other devices are signed out when you do.</p>
      )}
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="admin-current-password" className="mb-1 block text-xs font-semibold text-slate-700">{temporary ? "Temporary password" : "Current password"}</label>
          <input id="admin-current-password" type="password" autoComplete="current-password" className="input w-full" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="admin-new-password" className="mb-1 block text-xs font-semibold text-slate-700">New password</label>
          <input id="admin-new-password" type="password" autoComplete="new-password" className="input w-full" value={next} onChange={(e) => setNext(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="admin-confirm-password" className="mb-1 block text-xs font-semibold text-slate-700">Type it again</label>
          <input id="admin-confirm-password" type="password" autoComplete="new-password" className="input w-full" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </div>
        <div className="sm:col-span-3">
          <button className="btn btn-primary" disabled={busy || !current || !next || !confirm}>{busy ? "Saving…" : "Change password"}</button>
        </div>
      </form>
    </div>
  );
}
