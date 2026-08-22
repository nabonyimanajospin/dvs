"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import BrandLogo from "@/components/BrandLogo";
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

  useEffect(() => {
    async function redirectIfAuthenticated() {
      const user = await resolveCurrentUser();
      if (user && user.role === "super_admin") {
        router.push("/admin");
      }
    }
    void redirectIfAuthenticated();
  }, [router]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    setLoading(true);
    try {
      // loginUser() already returns the user object and seeds the auth cache —
      // no need for an extra getCurrentUser() / /auth/me call here.
      const result = await loginUser(email, password);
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
      router.replace("/admin");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Login failed";
      setFormError(msg);
      showToast(msg, "error");
    } finally {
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
        <form className="space-y-4" onSubmit={onSubmit}>
          <TextField label="Email" type="email" value={email} onChange={setEmail} required />
          <TextField label="Password" type="password" value={password} onChange={setPassword} required />
          {formError ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {formError}
            </p>
          ) : null}
          <SubmitButton label="Sign in" loadingLabel="Signing in..." isLoading={loading} className="w-full" />
        </form>
      </div>
    </div>
  );
}
