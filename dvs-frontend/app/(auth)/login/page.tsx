"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import FormMessage from "@/components/form/FormMessage";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { clearAccessToken, getAccessToken } from "@/lib/auth";
import { getCurrentUser, getDefaultRouteForRole, loginUser, resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loggedInUser, setLoggedInUser] = useState<CurrentUser | null>(null);

  useEffect(() => {
    async function redirectIfAuthenticated() {
      if (!getAccessToken()) return;
      const user = await resolveCurrentUser();
      if (user) {
        if (user.role === "super_admin") {
          setLoggedInUser(user);
        } else {
          router.replace(getDefaultRouteForRole(user.role));
        }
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
      if (user.role === "super_admin") {
        setMessage("Please use the administration portal to sign in.");
        setLoading(false);
        return;
      }
      setMessage("Login successful. Redirecting...");
      router.replace(getDefaultRouteForRole(user.role));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  if (loggedInUser) {
    return (
      <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
        <div className="card w-full max-w-md text-center">
          <p className="text-slate-700">You are already signed in as <strong>{loggedInUser.email}</strong>.</p>
          <button
            className="btn btn-outline mt-4"
            onClick={() => { clearAccessToken(); setLoggedInUser(null); }}
            type="button"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md">
        <div className="text-center mb-6">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500 text-white text-xl font-bold mb-3">D</div>
          <h1 className="text-2xl font-bold text-brand-900">Institution Login</h1>
          <p className="mt-1 text-sm text-slate-500">Sign in to register and manage documents.</p>
        </div>
        <form className="space-y-4" onSubmit={onSubmit}>
          <TextField label="Email" type="email" value={email} onChange={setEmail} required />
          <TextField label="Password" type="password" value={password} onChange={setPassword} required />
          <SubmitButton label="Sign in" loadingLabel="Signing in..." isLoading={loading} className="w-full" />
          {message && (
            <FormMessage
              message={message}
              variant={
                message.includes("successful")
                  ? "success"
                  : message.toLowerCase().includes("under review")
                    ? "info"
                    : "error"
              }
            />
          )}
        </form>
        <p className="mt-5 text-center text-sm text-slate-400">
          Not registered yet?{" "}
          <a href="/register" className="text-brand-700 underline">Join as Institution</a>
        </p>
      </div>
    </div>
  );
}
