"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import BrandLogo from "@/components/BrandLogo";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { CardSkeleton } from "@/components/Skeleton";
import { apiFetch } from "@/lib/api";
import { clearAccessToken, notifyAuthStateChanged } from "@/lib/auth";
import { safeDashboardNextPath } from "@/lib/navigation";
import { loginSchema } from "@/lib/schemas/auth";
import { getDefaultRouteForRole, loginUser, getCachedUser, type CurrentUser } from "@/lib/services/auth";
import { showToast } from "@/lib/toast";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";
import MfaLoginForm from "@/components/auth/MfaLoginForm";

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeDashboardNextPath(searchParams.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [loggedInUser, setLoggedInUser] = useState<CurrentUser | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);

  useEffect(() => {
    router.prefetch("/dashboard");
    router.prefetch("/admin");
    // Use cached user only — never block the login form on a network probe.
    // If there is no cache the user simply sees the form immediately.
    const cached = getCachedUser();
    if (cached) {
      if (cached.role === "super_admin") {
        setLoggedInUser(cached);
      } else {
        router.push(nextPath ?? getDefaultRouteForRole(cached.role));
      }
    }
  }, [router, nextPath]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextErrors: { email?: string; password?: string } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "email" || key === "password") {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }
    setFieldErrors({});
    setFormError(null);
    setLoading(true);
    try {
      const result = await loginUser(parsed.data.email, parsed.data.password);
      if (result.mfa_required && result.mfa_challenge_token) {
        setChallenge(result.mfa_challenge_token); setPassword(""); setLoading(false); return;
      }
      const user = result.user;
      if (!user) {
        throw new Error("Login succeeded but your profile could not be loaded. Please try again.");
      }
      if (user.role === "super_admin") {
        try {
          await apiFetch("/auth/logout", { method: "POST" });
        } catch {
          /* ignore */
        }
        clearAccessToken();
        notifyAuthStateChanged();
        const msg = "Please use the administration portal to sign in.";
        setFormError(msg);
        showToast(msg, "info");
        setLoading(false);
        return;
      }
      showToast("Signed in successfully.", "success");
      notifyAuthStateChanged();
      const target = nextPath ?? getDefaultRouteForRole(user.role);
      window.location.assign(target);
      // Reset loading after a short delay so the button doesn't freeze
      // if the router transition is slow or the page is already cached.
      setTimeout(() => setLoading(false), 3000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Login failed";
      setFormError(msg);
      showToast(msg, "error");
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
            onClick={async () => {
              try { await apiFetch("/auth/logout", { method: "POST" }); } catch {}
              clearAccessToken();
              setLoggedInUser(null);
            }}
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
        <div className="mb-4">
          <Link href="/" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors">
            ← Back to Home
          </Link>
        </div>
        <div className="text-center mb-6">
          <div className="mb-3 flex justify-center">
            <BrandLogo href={undefined} size="md" />
          </div>
          <h1 className="text-2xl font-bold text-brand-900">Institution Login</h1>
          <p className="mt-1 text-sm text-slate-500">
            Sign in to issue credentials, manage holders, and track verifications.
          </p>
        </div>

        {!challenge && <div className="mb-5">
          <GoogleSignInButton
            onMfaRequired={setChallenge}
            onSuccess={(user) => {
              if (user.role === "super_admin") {
                const msg = "Please use the administration portal to sign in.";
                setFormError(msg);
                showToast(msg, "info");
                return;
              }
              showToast("Signed in with Google successfully.", "success");
              const target = nextPath ?? getDefaultRouteForRole(user.role);
              window.location.assign(target);
            }}
            onError={(msg) => {
              setFormError(msg);
              showToast(msg, "error");
            }}
            disabled={loading}
          />

          <div className="relative my-5 flex items-center justify-center">
            <div className="w-full border-t border-slate-200" />
            <span className="absolute bg-white px-3 text-xs font-medium uppercase tracking-wider text-slate-400">
              or continue with email
            </span>
          </div>
        </div>}

        {challenge ? <MfaLoginForm challenge={challenge} onCancel={() => setChallenge(null)} onSuccess={(user) => { notifyAuthStateChanged(); window.location.assign(user.role === "super_admin" ? "/admin" : nextPath ?? "/dashboard"); }} /> : <form className="space-y-4" onSubmit={onSubmit} noValidate>
          <TextField
            label="Email"
            name="email"
            type="email"
            value={email}
            autoComplete="email"
            error={fieldErrors.email}
            onChange={(value) => {
              setEmail(value);
              if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
            }}
            required
          />
          <TextField
            label="Password"
            name="password"
            type="password"
            value={password}
            autoComplete="current-password"
            error={fieldErrors.password}
            onChange={(value) => {
              setPassword(value);
              if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }));
            }}
            required
          />
          {formError ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
              {formError}
            </p>
          ) : null}
          <SubmitButton label="Sign in" loadingLabel="Signing in..." isLoading={loading} className="w-full" />
        </form>}
        <p className="mt-3 text-center text-sm">
          <Link href="/forgot-password" className="text-brand-700 underline hover:text-brand-800">
            Forgot password?
          </Link>
        </p>
        <p className="mt-4 text-center text-sm text-slate-400">
          Not registered yet?{" "}
          <a href="/register" className="text-brand-700 underline">Join as Institution</a>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
        <div className="card w-full max-w-md"><CardSkeleton /></div>
      </div>
    }>
      <LoginPageContent />
    </Suspense>
  );
}
