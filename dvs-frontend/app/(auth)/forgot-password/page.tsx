"use client";

import { FormEvent, Suspense, useState } from "react";
import Link from "next/link";
import BrandLogo from "@/components/BrandLogo";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { CardSkeleton } from "@/components/Skeleton";
import { apiFetch } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { showToast } from "@/lib/toast";
import { useLanguage } from "@/lib/i18n/LanguageProvider";

function ForgotPasswordContent() {
  const { t } = useLanguage();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<ApiEnvelope<{ status: string; message: string }>>("/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      if (!res.success) throw new Error(res.error?.message || t("form.requestFailed"));
      setSent(true);
      showToast(t("forgot.sentText"), "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : t("form.requestFailed"), "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md">
        <div className="mb-4">
          <Link href="/login" className="tap text-sm text-slate-500 hover:text-brand-700">
            {t("forgot.back")}
          </Link>
        </div>
        <div className="text-center mb-6">
          <div className="mb-3 flex justify-center">
            <BrandLogo href={undefined} size="md" />
          </div>
          <h1 className="text-2xl font-bold text-brand-900">{t("forgot.title")}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {t("forgot.text")}
          </p>
        </div>

        {sent ? (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-800 text-center">
            <p className="font-semibold">{t("forgot.sentTitle")}</p>
            <p className="mt-1">{t("forgot.sentText")}</p>
            <Link href="/login" className="btn btn-outline mt-4 inline-block">
              {t("forgot.return")}
            </Link>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={onSubmit}>
            <TextField
              label={t("form.email")}
              name="email"
              type="email"
              value={email}
              autoComplete="email"
              onChange={setEmail}
              required
            />
            <SubmitButton label={t("forgot.submit")} loadingLabel={t("forgot.submitting")} isLoading={loading} className="w-full" />
          </form>
        )}
      </div>
    </div>
  );
}

export default function ForgotPasswordPage() {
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
      <ForgotPasswordContent />
    </Suspense>
  );
}
