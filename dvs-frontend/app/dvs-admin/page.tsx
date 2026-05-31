"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import FormMessage from "@/components/form/FormMessage";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { getAccessToken } from "@/lib/auth";
import { getCurrentUser, loginUser, resolveCurrentUser } from "@/lib/services/auth";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    async function redirectIfAuthenticated() {
      if (!getAccessToken()) return;
      const user = await resolveCurrentUser();
      if (user && user.role === "super_admin") {
        router.replace("/admin");
      }
    }
    void redirectIfAuthenticated();
  }, [router]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    try {
      await loginUser(email, password);
      const user = await getCurrentUser();
      if (user.role !== "super_admin") {
        setMessage("Access denied. This portal is for system administrators only.");
        setLoading(false);
        return;
      }
      router.replace("/admin");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Login failed");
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
          {message && (
            <FormMessage
              message={message}
              variant={message.includes("successful") ? "success" : "error"}
            />
          )}
        </form>
      </div>
    </div>
  );
}
