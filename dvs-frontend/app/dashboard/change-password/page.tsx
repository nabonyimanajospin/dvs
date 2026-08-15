"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { useRouter } from "next/navigation";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { type CurrentUser } from "@/lib/services/auth";
import { apiFetchWithAuth } from "@/lib/api";
import { changePasswordSchema } from "@/lib/schemas/auth";
import type { ApiEnvelope } from "@/lib/api-types";
import { showToast } from "@/lib/toast";

type ChangePasswordResult = {
  status: string;
  user?: CurrentUser;
};

export default function ChangePasswordPage() {
  const router = useRouter();
  const { user, refreshUser } = useDashboardAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const parsed = changePasswordSchema.safeParse({
      current_password: currentPassword,
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
    if (!parsed.success) {
      showToast(parsed.error.errors[0]?.message ?? "Please check the form.", "error");
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<ChangePasswordResult>>("/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: parsed.data.current_password,
          new_password: parsed.data.new_password,
        }),
      });
      if (!res.success) throw new Error(res.error?.message || "Failed to change password");
      const updated = res.data.user ?? (await refreshUser());
      showToast("Password changed successfully.", "success");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      if (updated && !updated.must_change_password) {
        router.replace("/dashboard");
        return;
      }
      setSuccess(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unexpected error", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md">
        <PageHeader
          title={user.must_change_password ? "Set your new password" : "Change Password"}
          subtitle={
            user.must_change_password
              ? "Before you continue, choose a personal password for your DDVS account."
              : "Update your account password. Use at least 8 characters."
          }
        />

        {user.must_change_password && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            This is a one-time step for new accounts. After updating your password you will go straight to your dashboard.
          </div>
        )}

        {success ? (
          <div className="mt-5 text-center">
            
            <p className="text-green-700 font-medium">Password changed successfully.</p>
            <p className="mt-2 text-sm text-slate-500">You can now use your new password to log in.</p>
            <button
              type="button"
              className="btn btn-primary mt-5"
              onClick={() => router.replace("/dashboard")}
            >
              Back to Dashboard
            </button>
          </div>
        ) : (
          <form className="mt-5 space-y-4" onSubmit={onSubmit}>
            <TextField
              label="Current Password"
              type="password"
              value={currentPassword}
              onChange={setCurrentPassword}
              placeholder="Your current password"
              required
            />
            <TextField
              label="New Password"
              type="password"
              value={newPassword}
              onChange={setNewPassword}
              placeholder="Minimum 8 characters"
              required
            />
            <TextField
              label="Confirm New Password"
              type="password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              placeholder="Repeat new password"
              required
            />
            <SubmitButton
              label="Change Password"
              loadingLabel="Updating..."
              isLoading={loading}
              className="w-full"
            />
            {!user.must_change_password && (
              <Link href="/dashboard" className="block text-center text-sm text-slate-400 hover:text-slate-600">
                Cancel
              </Link>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
