"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import FormMessage from "@/components/form/FormMessage";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { apiFetchWithAuth } from "@/lib/api";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string } | null;
};

export default function ChangePasswordPage() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    if (currentPassword === newPassword) {
      setError("New password must be different from your current password.");
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>("/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      if (!res.success) throw new Error(res.error?.message || "Failed to change password");
      setSuccess(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md">
        <PageHeader
          title="Change Password"
          subtitle="Update your account password. Use at least 8 characters."
        />

        {success ? (
          <div className="mt-5 text-center">
            <div className="text-4xl mb-3">✅</div>
            <p className="text-green-700 font-medium">Password changed successfully.</p>
            <p className="mt-2 text-sm text-slate-500">You can now use your new password to log in.</p>
            <Link href="/dashboard" className="btn btn-primary mt-5 inline-block">
              Back to Dashboard
            </Link>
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
            {error && <FormMessage message={error} variant="error" />}
            <SubmitButton
              label="Change Password"
              loadingLabel="Updating..."
              isLoading={loading}
              className="w-full"
            />
            <Link href="/dashboard" className="block text-center text-sm text-slate-400 hover:text-slate-600">
              Cancel
            </Link>
          </form>
        )}
      </div>
    </div>
  );
}
