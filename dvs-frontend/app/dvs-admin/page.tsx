"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
// auth: cookie-based sessions handled via resolveCurrentUser()
import { loginUser, resolveCurrentUser } from "@/lib/services/auth";
import { showToast } from "@/lib/toast";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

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
    setLoading(true);
    try {
      // loginUser() already returns the user object and seeds the auth cache —
      // no need for an extra getCurrentUser() / /auth/me call here.
      const result = await loginUser(email, password);
      const user = result.user;
      if (!user || user.role !== "super_admin") {
        showToast("Access denied. This portal is for system administrators only.", "error");
        setLoading(false);
        return;
      }
      router.replace("/admin");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Login failed", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md">
        <div className="text-center mb-6">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800 text-white text-xl font-bold mb-3">⚙</div>
          <h1 className="text-2xl font-bold text-slate-900">System Administration</h1>
          <p className="mt-1 text-sm text-slate-500">Restricted access. Authorized personnel only.</p>
        </div>
        <form className="space-y-4" onSubmit={onSubmit}>
          <TextField label="Email" type="email" value={email} onChange={setEmail} required />
          <TextField label="Password" type="password" value={password} onChange={setPassword} required />
          <SubmitButton label="Sign in" loadingLabel="Signing in..." isLoading={loading} className="w-full" />
        </form>
      </div>
    </div>
  );
}
