"use client";

import { FormEvent, useState } from "react";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { verifyMfaLogin, type CurrentUser } from "@/lib/services/auth";

export default function MfaLoginForm({ challenge, onSuccess, onCancel }: {
  challenge: string; onSuccess: (user: CurrentUser) => void; onCancel: () => void;
}) {
  const { t } = useLanguage();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try { onSuccess(await verifyMfaLogin(challenge, code)); }
    catch (err) { setError(err instanceof Error ? err.message : t("mfa.failed")); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="space-y-4">
    <p className="text-sm text-slate-600">{t("mfa.text")}</p>
    <div><label htmlFor="mfa-login-code" className="label">{t("mfa.label")}</label><input id="mfa-login-code" className="input" autoComplete="one-time-code" autoFocus value={code} onChange={event => setCode(event.target.value)} minLength={6} maxLength={64} required disabled={busy} /></div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <button className="btn btn-primary w-full" disabled={busy || code.trim().length < 6}>{busy ? t("mfa.submitting") : t("mfa.submit")}</button>
    <button type="button" className="btn btn-outline w-full" disabled={busy} onClick={onCancel}>{t("mfa.back")}</button>
  </form>;
}
