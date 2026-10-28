"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ShieldCheck } from "lucide-react";
import AuthenticatorSetupStep from "@/components/account/AuthenticatorSetupStep";
import { CardSkeleton } from "@/components/Skeleton";
import { apiFetchWithAuth } from "@/lib/api";
import { showToast } from "@/lib/toast";

type Status = { mfa_enabled: boolean; recovery_codes_remaining: number };
type Enrolment = { provisioning_uri: string; qr_png_base64?: string; manual_key?: string; recovery_codes: string[] };
type Envelope<T> = { success: boolean; data: T; error?: { message: string } | null };

/** Optional two-step sign-in for institution staff: a code from an authenticator app after the password. */
export default function TwoStepPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [turningOff, setTurningOff] = useState(false);
  const [offPassword, setOffPassword] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiFetchWithAuth<Envelope<Status>>("/auth/mfa/status");
      setStatus(res.success ? res.data : { mfa_enabled: false, recovery_codes_remaining: 0 });
    } catch {
      setStatus({ mfa_enabled: false, recovery_codes_remaining: 0 });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function call<T>(path: string, method: string, body: unknown): Promise<T> {
    const res = await apiFetchWithAuth<Envelope<T>>(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.success) throw new Error(res.error?.message || "That did not work. Please try again.");
    return res.data;
  }

  async function start(event: React.FormEvent) {
    event.preventDefault();
    setProblem(null);
    setBusy(true);
    try {
      setEnrolment(await call<Enrolment>("/auth/mfa/enroll", "POST", { current_password: password }));
      setPassword("");
      setCode("");
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    setProblem(null);
    setBusy(true);
    try {
      await call("/auth/mfa/confirm", "POST", { code: code.trim() });
      setEnrolment(null);
      setCode("");
      showToast("Two-step sign-in is on.", "success");
      await load();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "That code did not work. Check the app and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      await call("/auth/mfa/enroll", "DELETE", { current_password: offPassword });
      setTurningOff(false);
      setOffPassword("");
      showToast("Two-step sign-in is off.", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "That did not work. Check your password.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function copyCodes() {
    if (!enrolment) return;
    try {
      await navigator.clipboard.writeText(enrolment.recovery_codes.join("\n"));
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 2500);
    } catch {
      showToast("Could not copy. Write the codes down instead.", "error");
    }
  }

  if (!status) return <CardSkeleton />;

  if (status.mfa_enabled) {
    return (
      <section className="card space-y-4" aria-labelledby="two-step-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="two-step-heading" className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Two-step sign-in is on
          </h2>
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-800">On</span>
        </div>
        <p className="max-w-prose text-sm text-slate-700">
          After your password, you also enter the 6-digit code from your authenticator app. Someone who learns your password still cannot sign in as you.
        </p>
        <p className="text-sm text-slate-600">
          Recovery codes left: <strong className="text-slate-900">{status.recovery_codes_remaining}</strong> of 10. Each works once, if you lose your phone.
        </p>
        {turningOff ? (
          <form
            className="space-y-2 rounded-md border border-rose-200 bg-rose-50 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              void turnOff();
            }}
          >
            <p className="text-sm font-semibold text-rose-900">Turn off two-step sign-in?</p>
            <p className="text-sm text-rose-900">Your account will be protected by your password alone. Enter your password to confirm.</p>
            <input
              type="password"
              className="input w-full max-w-sm"
              autoComplete="current-password"
              aria-label="Your password"
              value={offPassword}
              onChange={(event) => setOffPassword(event.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn btn-danger text-sm" disabled={busy || !offPassword}>
                {busy ? "Working..." : "Turn off"}
              </button>
              <button
                type="button"
                className="btn btn-outline text-sm"
                onClick={() => {
                  setTurningOff(false);
                  setOffPassword("");
                }}
              >
                Keep it on
              </button>
            </div>
          </form>
        ) : (
          <div>
            <button type="button" className="btn btn-outline px-3 py-2 text-xs text-rose-700" onClick={() => setTurningOff(true)}>
              Turn off two-step sign-in
            </button>
          </div>
        )}
      </section>
    );
  }

  if (enrolment) {
    return (
      <section className="card space-y-5" aria-labelledby="two-step-heading">
        <h2 id="two-step-heading" className="text-base font-semibold text-slate-900">
          Set up two-step sign-in
        </h2>
        <div className="space-y-2 rounded-md border border-slate-200 p-4">
          <h3 className="text-sm font-semibold text-slate-900">1. Add this account to an authenticator app</h3>
          <p className="text-xs text-slate-600">Google Authenticator, Microsoft Authenticator, Authy or 1Password all work.</p>
          <AuthenticatorSetupStep provisioningUri={enrolment.provisioning_uri} qrPngBase64={enrolment.qr_png_base64} manualKey={enrolment.manual_key} />
        </div>
        <div className="space-y-2 rounded-md border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">2. Keep your recovery codes</h3>
            <button type="button" className="btn btn-outline gap-1.5 px-3 py-1.5 text-xs" onClick={() => void copyCodes()}>
              {copiedCodes ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {copiedCodes ? "Copied" : "Copy all codes"}
            </button>
          </div>
          <p className="rounded-md bg-amber-50 p-2.5 text-xs text-amber-900">
            These codes are the way back in if you lose your phone. Each works once. They are shown only now, so save them somewhere safe, away from your phone.
          </p>
          <div className="grid grid-cols-2 gap-2 font-mono text-xs text-slate-800 sm:grid-cols-5">
            {enrolment.recovery_codes.map((item) => (
              <span key={item} className="select-all rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-center">
                {item}
              </span>
            ))}
          </div>
        </div>
        <form onSubmit={(event) => void confirm(event)} className="space-y-2 rounded-md border border-slate-200 p-4">
          <h3 className="text-sm font-semibold text-slate-900">3. Enter the 6-digit code to switch it on</h3>
          <div className="flex flex-wrap items-center gap-3">
            <input
              className="input w-40 text-center font-mono text-lg tracking-[0.2em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              aria-label="6-digit code"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
            <button type="submit" className="btn btn-primary text-sm" disabled={busy || code.length < 6}>
              {busy ? "Checking..." : "Switch it on"}
            </button>
            <button type="button" className="btn btn-outline text-sm" onClick={() => setEnrolment(null)}>
              Cancel
            </button>
          </div>
          {problem && (
            <p role="alert" className="text-sm text-rose-700">
              {problem}
            </p>
          )}
        </form>
      </section>
    );
  }

  return (
    <section className="card space-y-4" aria-labelledby="two-step-heading">
      <h2 id="two-step-heading" className="text-base font-semibold text-slate-900">
        Add a second step to sign-in
      </h2>
      <p className="max-w-prose text-sm text-slate-700">
        After your password, you will also enter a 6-digit code from an app on your phone. If someone learns or guesses your password, they still cannot get in.
        It is optional, and recommended for anyone who issues or approves documents.
      </p>
      <form onSubmit={(event) => void start(event)} className="space-y-2">
        <label className="block text-sm font-medium text-slate-700">
          Your password, to start
          <input type="password" className="input mt-1 w-full max-w-sm" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {problem && (
          <p role="alert" className="text-sm text-rose-700">
            {problem}
          </p>
        )}
        <button type="submit" className="btn btn-primary text-sm" disabled={busy || !password}>
          {busy ? "Starting..." : "Set up two-step sign-in"}
        </button>
      </form>
    </section>
  );
}
