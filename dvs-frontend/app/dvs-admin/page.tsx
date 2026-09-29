"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import BrandLogo from "@/components/BrandLogo";
import MfaLoginForm from "@/components/auth/MfaLoginForm";
import Link from "next/link";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { notifyAuthStateChanged, clearAccessToken } from "@/lib/auth";
import { apiFetch } from "@/lib/api";
import { loginUser, resolveCurrentUser } from "@/lib/services/auth";
import { showToast } from "@/lib/toast";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);

  useEffect(() => {
    router.prefetch("/admin");
    async function redirectIfAuthenticated() {
      const user = await resolveCurrentUser();
      if (user && user.role === "super_admin") {
        router.push("/admin");
      }
    }
    void redirectIfAuthenticated().catch(() => { /* Keep the login form available during connection failures. */ });
  }, [router]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    setFormError(null);
    setLoading(true);
    try {
      const result = await loginUser(email, password);
      if (result.mfa_required && result.mfa_challenge_token) {
        setChallenge(result.mfa_challenge_token); setPassword(""); setLoading(false); return;
      }
      const user = result.user;
      if (!user || user.role !== "super_admin") {
        try {
          await apiFetch("/auth/logout", { method: "POST" });
        } catch {
          /* ignore */
        }
        clearAccessToken();
        notifyAuthStateChanged();
        const msg = "Access denied. This portal is for system administrators only.";
        setFormError(msg);
        showToast(msg, "error");
        setLoading(false);
        return;
      }
      notifyAuthStateChanged();
      window.location.assign("/admin");
      // Keep loading = true while router transition completes
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Login failed";
      setFormError(msg);
      showToast(msg, "error");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md">
        <div className="text-center mb-6">
          <div className="flex justify-center mb-4">
            <BrandLogo href={undefined} size="lg" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">System Administration</h1>
          <p className="mt-1 text-sm text-slate-500">Restricted access. Authorized personnel only.</p>
        </div>
        {challenge ? <MfaLoginForm challenge={challenge} onCancel={() => setChallenge(null)} onSuccess={(user) => { notifyAuthStateChanged(); window.location.assign(user.role === "super_admin" ? "/admin" : "/dashboard"); }} /> : <form className="space-y-4" onSubmit={onSubmit}>
          <TextField label="Email" type="email" autoComplete="username" value={email} onChange={setEmail} required />
          <TextField label="Password" type="password" autoComplete="current-password" value={password} onChange={setPassword} required />
          {formError ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {formError}
            </p>
          ) : null}
          <SubmitButton label="Sign in" loadingLabel="Signing in..." isLoading={loading} className="w-full" />
        </form>}
        <p className="mt-4 text-center text-sm"><Link href="/forgot-password" className="text-brand-700 underline">Forgot password?</Link></p>
      </div>
    </div>
  );
}
