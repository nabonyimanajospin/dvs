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
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { knownMessageKey } from "@/lib/i18n/account";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";
import MfaLoginForm from "@/components/auth/MfaLoginForm";

const SESSION_CHECK_WAIT_MS = 1500;

function LoginPageContent() {
  const { t } = useLanguage();
  const inMyLanguage = (message: string) => {
    const key = knownMessageKey(message);
    return key ? t(key) : message;
  };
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
  const [restoringSession, setRestoringSession] = useState(() => getCachedUser() === null);

  useEffect(() => {
    let cancelled = false;
    router.prefetch("/dashboard");
    router.prefetch("/admin");

    function routeSignedIn(user: CurrentUser) {
      if (user.role === "super_admin") {
        setLoggedInUser(user);
        setRestoringSession(false);
        return;
      }
      router.replace(nextPath ?? getDefaultRouteForRole(user.role));
    }

    const cached = getCachedUser();
    if (cached) {
      routeSignedIn(cached);
      return;
    }

    // False "session_expired" redirects leave httpOnly cookies intact while the
    // in-memory cache is empty — probe once so a still-valid staff session is
    // sent back to the dashboard (e.g. Templates) instead of a stuck login form.
    void import("@/lib/services/auth").then(({ resolveCurrentUser }) =>
      resolveCurrentUser({ force: true })
        .then((user) => {
          if (cancelled) return;
          if (user) {
            routeSignedIn(user);
            return;
          }
          setRestoringSession(false);
        })
        .catch(() => {
          if (!cancelled) setRestoringSession(false);
        }),
    );

    // On a slow connection, do not keep the form away: the check goes on, and a valid session still leads on.
    const showFormAnyway = setTimeout(() => setRestoringSession(false), SESSION_CHECK_WAIT_MS);

    return () => {
      cancelled = true;
      clearTimeout(showFormAnyway);
    };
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
          nextErrors[key] = inMyLanguage(issue.message);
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
        throw new Error(t("login.noProfile"));
      }
      if (user.role === "super_admin") {
        try {
          await apiFetch("/auth/logout", { method: "POST" });
        } catch {
          /* ignore */
        }
        clearAccessToken();
        notifyAuthStateChanged();
        const msg = t("login.useAdminPortal");
        setFormError(msg);
        showToast(msg, "info");
        setLoading(false);
        return;
      }
      showToast(t("login.success"), "success");
      notifyAuthStateChanged();
      const target = nextPath ?? getDefaultRouteForRole(user.role);
      router.replace(target);
    } catch (err) {
      const msg = err instanceof Error ? inMyLanguage(err.message) : t("login.failed");
      setFormError(msg);
      showToast(msg, "error");
      setLoading(false);
    }
  }


  if (loggedInUser) {
    return (
      <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
        <div className="card w-full max-w-md text-center">
          <p className="text-slate-700">{t("login.alreadyIn", { email: loggedInUser.email })}</p>
          <button
            className="btn btn-outline mt-4"
            onClick={async () => {
              try { await apiFetch("/auth/logout", { method: "POST" }); } catch {}
              clearAccessToken();
              setLoggedInUser(null);
            }}
            type="button"
          >
            {t("login.signOut")}
          </button>
        </div>
      </div>
    );
  }

  if (restoringSession) {
    return (
      <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
        <div className="card w-full max-w-md">
          <CardSkeleton />
          <p className="mt-4 text-center text-sm text-slate-500">{t("login.checking")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-md animate-fade-in">
        <div className="mb-4">
          <Link href="/" className="tap inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors">
            {t("form.backHome")}
          </Link>
        </div>
        <div className="text-center mb-6">
          <div className="mb-3 flex justify-center">
            <BrandLogo href={undefined} size="md" />
          </div>
          <h1 className="text-2xl font-bold text-brand-900">{t("login.title")}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {t("login.subtitle")}
          </p>
        </div>

        {/* Google sign-in is only offered when it is configured; otherwise people would meet setup instructions. */}
        {!challenge && Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) && <div className="mb-5">
          <GoogleSignInButton
            onMfaRequired={setChallenge}
            onSuccess={(user) => {
              if (user.role === "super_admin") {
                const msg = t("login.useAdminPortal");
                setFormError(msg);
                showToast(msg, "info");
                return;
              }
              showToast(t("login.success"), "success");
              const target = nextPath ?? getDefaultRouteForRole(user.role);
              router.replace(target);
            }}
            onError={(msg) => {
              setFormError(msg);
              showToast(msg, "error");
            }}
            disabled={loading}
          />

          <div className="relative my-5 flex items-center justify-center">
            <div className="w-full border-t border-slate-200" />
            <span className="absolute bg-white px-3 text-xs font-medium uppercase tracking-wider text-slate-500">
              {t("login.orEmail")}
            </span>
          </div>
        </div>}

        {challenge ? <MfaLoginForm challenge={challenge} onCancel={() => setChallenge(null)} onSuccess={(user) => { notifyAuthStateChanged(); window.location.assign(user.role === "super_admin" ? "/admin" : nextPath ?? "/dashboard"); }} /> : <form className="space-y-4" onSubmit={onSubmit} noValidate>
          <TextField
            label={t("form.email")}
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
            label={t("form.password")}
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
          <SubmitButton label={t("login.submit")} loadingLabel={t("login.submitting")} isLoading={loading} className="w-full" />
        </form>}
        <p className="mt-3 text-center text-sm">
          <Link href="/forgot-password" className="tap text-brand-700 underline hover:text-brand-800">
            {t("login.forgot")}
          </Link>
        </p>
        <p className="mt-4 text-center text-sm text-slate-400">
          {t("login.notRegistered")}{" "}
          <a href="/register" className="tap text-brand-700 underline">{t("login.join")}</a>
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
