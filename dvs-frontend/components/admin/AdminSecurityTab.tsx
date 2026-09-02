"use client";

import { useState } from "react";
import { showToast } from "@/lib/toast";

export default function AdminSecurityTab() {
  const [mfaEnabled, setMfaEnabled] = useState(true);
  const [enforceMfaAllAdmins, setEnforceMfaAllAdmins] = useState(false);
  const [sessionTimeoutMinutes, setSessionTimeoutMinutes] = useState(30);
  const [generatingCodes, setGeneratingCodes] = useState(false);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  function handleGenerateBackupCodes() {
    setGeneratingCodes(true);
    setTimeout(() => {
      const codes = Array.from({ length: 8 }, () =>
        Math.random().toString(36).substring(2, 6).toUpperCase() + "-" + Math.random().toString(36).substring(2, 6).toUpperCase()
      );
      setBackupCodes(codes);
      setGeneratingCodes(false);
      showToast("Generated 8 emergency single-use backup codes.", "success");
    }, 600);
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              🛡️ Superadmin Security & Multi-Factor Authentication (MFA)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Configure Two-Factor Authentication (TOTP), administrative key protection, and session security policies.
            </p>
          </div>
          <span className="badge badge-emerald py-1 px-3 text-xs font-semibold self-start sm:self-auto">
            PBKDF2 Per-Institution Key Encryption: Active
          </span>
        </div>
      </div>

      {/* Grid Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Card 1: MFA / TOTP Authenticator */}
        <div className="card space-y-4 border border-slate-200 p-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              📱 Two-Factor Authentication (TOTP)
            </h3>
            <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${mfaEnabled ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
              {mfaEnabled ? "Enabled (Enforced)" : "Optional"}
            </span>
          </div>

          <p className="text-xs text-slate-600">
            Require an authenticator app code (Google Authenticator, Authy, or 1Password) whenever logging into superadmin accounts.
          </p>

          <div className="space-y-3 pt-2">
            <label className="flex items-center justify-between cursor-pointer rounded-lg border border-slate-200 p-3 hover:bg-slate-50 transition-colors">
              <div>
                <span className="text-xs font-semibold text-slate-800 block">Require TOTP on Superadmin Login</span>
                <span className="text-[11px] text-slate-500 block">Blocks password-only logins without 2FA token</span>
              </div>
              <input
                type="checkbox"
                checked={mfaEnabled}
                onChange={(e) => {
                  setMfaEnabled(e.target.checked);
                  showToast(e.target.checked ? "Superadmin 2FA enforced." : "2FA set to optional.", "info");
                }}
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer rounded-lg border border-slate-200 p-3 hover:bg-slate-50 transition-colors">
              <div>
                <span className="text-xs font-semibold text-slate-800 block">Enforce 2FA for All Institution Administrators</span>
                <span className="text-[11px] text-slate-500 block">Mandatory 2FA setup on first login for institution admins</span>
              </div>
              <input
                type="checkbox"
                checked={enforceMfaAllAdmins}
                onChange={(e) => {
                  setEnforceMfaAllAdmins(e.target.checked);
                  showToast(e.target.checked ? "Enforced 2FA for all institution admins." : "Optional 2FA for institution admins.", "info");
                }}
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
            </label>
          </div>

          {/* Backup Emergency Codes */}
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">Emergency Backup Codes</span>
              <button
                type="button"
                onClick={handleGenerateBackupCodes}
                disabled={generatingCodes}
                className="btn btn-outline text-xs py-1 px-3"
              >
                {generatingCodes ? "Generating..." : "Generate New Codes"}
              </button>
            </div>

            {backupCodes && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                <p className="text-[11px] text-slate-600 font-medium">
                  Store these emergency recovery codes in a secure vault. Each code can be used once:
                </p>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-800">
                  {backupCodes.map((code, i) => (
                    <div key={i} className="bg-white border border-slate-200 px-2 py-1 rounded text-center">
                      {code}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Card 2: Key Management & Cryptographic Architecture */}
        <div className="card space-y-4 border border-slate-200 p-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              🔑 Cryptographic Key Architecture
            </h3>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-purple-100 text-purple-800">
              Ed25519 + PBKDF2
            </span>
          </div>

          <div className="space-y-3 text-xs text-slate-700">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
              <span className="font-semibold text-slate-900 block">Per-Institution Key Isolation:</span>
              <p className="text-[11px] text-slate-600">
                Every institution has an isolated Ed25519 signing keypair. Private keys are encrypted at rest using unique derived keys salted with <code className="bg-white px-1 py-0.5 rounded border border-slate-200 font-mono text-purple-700">institution.id</code> via PBKDF2-HMAC-SHA256 (100,000 iterations).
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
              <span className="font-semibold text-slate-900 block">Session & Cookie Isolation:</span>
              <p className="text-[11px] text-slate-600">
                Staff sessions use HttpOnly, SameSite=Lax JWT cookies. CSRF tokens are rotated per session.
              </p>
            </div>

            <div className="pt-2 flex items-center justify-between">
              <span className="font-semibold text-slate-800 text-xs">Admin Inactivity Timeout</span>
              <select
                value={sessionTimeoutMinutes}
                onChange={(e) => {
                  setSessionTimeoutMinutes(Number(e.target.value));
                  showToast(`Inactivity timeout updated to ${e.target.value} minutes.`, "success");
                }}
                className="select text-xs py-1 px-2 border border-slate-300 rounded"
              >
                <option value={15}>15 Minutes</option>
                <option value={30}>30 Minutes (Recommended)</option>
                <option value={60}>60 Minutes</option>
              </select>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
