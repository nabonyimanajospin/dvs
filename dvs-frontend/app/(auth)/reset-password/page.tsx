"use client";

import { FormEvent, Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import BrandLogo from "@/components/BrandLogo";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { CardSkeleton } from "@/components/Skeleton";
import { apiFetch } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { showToast } from "@/lib/toast";

function ResetPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token) {
      showToast("Invalid reset link. Request a new one from the login page.", "error");
      return;
    }
    if (password.length < 10) {
      showToast("Password must be at least 10 characters.", "error");
      return;
    }
    if (password !== confirm) {
      showToast("Passwords do not match.", "error");
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<ApiEnvelope<{ status: string; message: string }>>("/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, new_password: password }),
      });
      if (!res.success) throw new Error(res.error?.message || "Reset failed");
      showToast("Password updated. Sign in with your new password.", "success");
      router.replace("/login");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Reset failed", "error");
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
        <div className="card w-full max-w-md text-center text-sm text-slate-600">
          <p>This reset link is invalid or missing.</p>
          <Link href="/forgot-password" className="btn btn-primary mt-4 inline-block">
            Request a new link
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md">
        <div className="text-center mb-6">
          <div className="mb-3 flex justify-center">
            <BrandLogo href={undefined} size="md" />
          </div>
          <h1 className="text-2xl font-bold text-brand-900">Choose a new password</h1>
        </div>
        <form className="space-y-4" onSubmit={onSubmit}>
          <TextField
            label="New password"
            name="password"
            type="password"
            value={password}
            autoComplete="new-password"
            onChange={setPassword}
            required
          />
          <TextField
            label="Confirm password"
            name="confirm"
            type="password"
            value={confirm}
            autoComplete="new-password"
            onChange={setConfirm}
            required
          />
          <SubmitButton label="Update password" loadingLabel="Updating…" isLoading={loading} className="w-full" />
        </form>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
          <div className="card w-full max-w-md">
            <CardSkeleton />
          </div>
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
