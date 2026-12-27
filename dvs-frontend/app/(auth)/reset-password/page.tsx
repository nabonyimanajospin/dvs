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
import { useLanguage } from "@/lib/i18n/LanguageProvider";

function ResetPasswordContent() {
  const { t } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 10) {
      setError(t("form.passwordShort"));
      return;
    }
    if (password !== confirm) {
      setError(t("form.passwordsDiffer"));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<ApiEnvelope<{ status: string; message: string }>>("/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, new_password: password }),
      });
      if (!res.success) throw new Error(res.error?.message || t("form.requestFailed"));
      showToast(t("reset.done"), "success");
      router.replace("/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("form.requestFailed"));
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
        <div className="card w-full max-w-md text-center text-sm text-slate-600">
          <p>{t("reset.invalid")}</p>
          <Link href="/forgot-password" className="btn btn-primary mt-4 inline-block">
            {t("reset.requestNew")}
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
          <h1 className="text-2xl font-bold text-brand-900">{t("reset.title")}</h1>
        </div>
        <form className="space-y-4" onSubmit={onSubmit}>
          <TextField
            label={t("reset.new")}
            name="password"
            type="password"
            value={password}
            autoComplete="new-password"
            onChange={setPassword}
            required
          />
          <TextField
            label={t("reset.confirm")}
            name="confirm"
            type="password"
            value={confirm}
            autoComplete="new-password"
            onChange={setConfirm}
            required
          />
          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {error}
            </p>
          )}
          <SubmitButton label={t("reset.submit")} loadingLabel={t("reset.submitting")} isLoading={loading} className="w-full" />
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
