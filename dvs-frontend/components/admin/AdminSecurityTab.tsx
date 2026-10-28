"use client";

import { useEffect, useState } from "react";
import { apiFetchWithAuth } from "@/lib/api";
import AdminPasswordCard from "@/components/admin/AdminPasswordCard";
import AuthenticatorSetupStep from "@/components/account/AuthenticatorSetupStep";
import SessionsPanel from "@/components/account/SessionsPanel";
import { CardSkeleton } from "@/components/Skeleton";
import { showToast } from "@/lib/toast";
import { useSessionUser } from "@/lib/session-user";

interface MfaStatus {
  mfa_enabled: boolean;
  recovery_codes_remaining: number;
}

interface EnrollResponse {
  provisioning_uri: string;
  qr_png_base64?: string;
  manual_key?: string;
  recovery_codes: string[];
  message: string;
}

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  error?: { message: string };
}

export default function AdminSecurityTab() {
  const { user: sessionUser, refreshUser } = useSessionUser();
  const mustEnroll = Boolean(sessionUser?.must_enroll_mfa);
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [loading, setLoading] = useState(true);

  // Enrollment flow state
  const [enrollData, setEnrollData] = useState<EnrollResponse | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [enrolling, setEnrolling] = useState(false);
  const [enrollPassword, setEnrollPassword] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  // Disable flow state
  const [showDisableModal, setShowDisableModal] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");
  const [disabling, setDisabling] = useState(false);

  useEffect(() => {
    fetchMfaStatus();
  }, []);

  async function fetchMfaStatus() {
    setLoading(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<MfaStatus>>("/auth/mfa/status");
      if (res.success && res.data) {
        setStatus(res.data);
      }
    } catch (err) {
      // If error fetching, default to not enabled
      setStatus({ mfa_enabled: false, recovery_codes_remaining: 0 });
    } finally {
      setLoading(false);
    }
  }

  async function handleStartEnroll(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollPassword) {
      showToast("Enter your current password to continue", "error");
      return;
    }
    setEnrolling(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<EnrollResponse>>("/auth/mfa/enroll", {
        method: "POST",
        body: JSON.stringify({ current_password: enrollPassword }),
      });
      if (res.success && res.data) {
        setEnrollPassword("");
        setEnrollData(res.data);
        setConfirmCode("");
        setCopiedCodes(false);
      } else {
        showToast("Failed to initiate MFA enrollment", "error");
      }
    } catch (err: any) {
      showToast(err.message || "Failed to initiate MFA enrollment", "error");
    } finally {
      setEnrolling(false);
    }
  }

  async function handleConfirmMfa(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmCode.trim()) {
      showToast("Please enter the 6-digit code from your authenticator app", "error");
      return;
    }
    setConfirming(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string; message: string }>>(
        "/auth/mfa/confirm",
        {
          method: "POST",
          body: JSON.stringify({ code: confirmCode.trim() }),
        }
      );
      if (res.success) {
        showToast("Two-Factor Authentication enabled successfully!", "success");
        setEnrollData(null);
        setConfirmCode("");
        fetchMfaStatus();
        await refreshUser(); // lifts the "set up two-step sign-in first" requirement
      } else {
        showToast(res.error?.message || "Invalid TOTP code", "error");
      }
    } catch (err: any) {
      showToast(err.message || "Invalid TOTP code. Please try again.", "error");
    } finally {
      setConfirming(false);
    }
  }

  async function handleDisableMfa(e: React.FormEvent) {
    e.preventDefault();
    if (!disablePassword) {
      showToast("Please enter your current password", "error");
      return;
    }
    setDisabling(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string; message: string }>>(
        "/auth/mfa/enroll",
        {
          method: "DELETE",
          body: JSON.stringify({ current_password: disablePassword }),
        }
      );
      if (res.success) {
        showToast("Two-Factor Authentication has been disabled.", "success");
        setShowDisableModal(false);
        setDisablePassword("");
        fetchMfaStatus();
      } else {
        showToast(res.error?.message || "Failed to disable MFA", "error");
      }
    } catch (err: any) {
      showToast(err.message || "Failed to disable MFA. Check password.", "error");
    } finally {
      setDisabling(false);
    }
  }

  function handleCopyCodes() {
    if (!enrollData?.recovery_codes) return;
    const text = enrollData.recovery_codes.join("\n");
    navigator.clipboard.writeText(text);
    setCopiedCodes(true);
    showToast("Recovery codes copied to clipboard!", "success");
    setTimeout(() => setCopiedCodes(false), 3000);
  }

  return (
    <section className="space-y-6" aria-labelledby="security-heading">
      {mustEnroll && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Set up two-step sign-in to continue</p>
          <p className="mt-1">
            This platform requires two-step sign-in for administrators. Follow the steps below (it takes about two minutes). Until it is
            on, the other administrator pages stay closed. Keep the recovery codes somewhere safe, away from your phone.
          </p>
        </div>
      )}

      <AdminPasswordCard />

      <SessionsPanel />

      <div className="card space-y-3">
        <h2 id="security-heading" className="text-lg font-bold text-slate-900">
          Account security & Multi-Factor Authentication
        </h2>
        <p className="text-sm text-slate-600">
          Protect your administrator account with industry-standard time-based one-time passwords (TOTP).
        </p>
      </div>

      {loading ? (
        <div role="status" aria-label="Checking security status">
          <CardSkeleton />
        </div>
      ) : status?.mfa_enabled ? (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <span className="flex h-3 w-3 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
              </span>
              <div>
                <h3 className="font-semibold text-emerald-950">Multi-Factor Authentication is Active</h3>
                <p className="text-sm text-emerald-800">
                  Your account requires a TOTP verification code from your authenticator app on login.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800 border border-emerald-300">
              Active
            </span>
          </div>

          <div className="pt-2 border-t border-emerald-200 flex items-center justify-between">
            <p className="text-sm text-emerald-900">
              Recovery codes remaining:{" "}
              <strong className="font-semibold">{status.recovery_codes_remaining}</strong> / 10
            </p>
            <button
              type="button"
              onClick={() => setShowDisableModal(true)}
              className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors"
            >
              Disable MFA
            </button>
          </div>
        </div>
      ) : enrollData ? (
        <div className="card space-y-6 border-slate-200 bg-slate-50 p-6">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900">Set Up Two-Factor Authentication</h3>
            <p className="text-sm text-slate-600">
              Follow these three steps to connect your authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, etc.).
            </p>
          </div>

          {/* Step 1 */}
          <div className="space-y-3 bg-white p-4 rounded-lg border border-slate-200">
            <h4 className="text-sm font-bold text-slate-900">Step 1: Add to your authenticator app</h4>
            <AuthenticatorSetupStep provisioningUri={enrollData.provisioning_uri} qrPngBase64={enrollData.qr_png_base64} manualKey={enrollData.manual_key} />
            <p className="text-xs text-slate-600">
              Copy this provisioning URI or paste it into your authenticator app:
            </p>
            <div className="flex items-center space-x-2">
              <input
                type="text"
                readOnly
                value={enrollData.provisioning_uri}
                className="input-field text-xs font-mono bg-slate-50 flex-1 truncate select-all"
                title={enrollData.provisioning_uri}
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(enrollData.provisioning_uri);
                  showToast("Provisioning URI copied!", "success");
                }}
                className="btn btn-secondary text-xs px-3 py-1.5 shrink-0"
              >
                Copy URI
              </button>
            </div>
          </div>

          {/* Step 2 */}
          <div className="space-y-3 bg-white p-4 rounded-lg border border-slate-200">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">Step 2: Save your emergency recovery codes</h4>
              <button
                type="button"
                onClick={handleCopyCodes}
                className="btn btn-secondary text-xs px-3 py-1"
              >
                {copiedCodes ? "Copied!" : "Copy all codes"}
              </button>
            </div>
            <p className="text-xs text-amber-800 bg-amber-50 p-2.5 rounded-lg border border-amber-200">
              <strong>Warning:</strong> These recovery codes allow access if you lose your authenticator device.
              Each code can only be used once. Store them in a safe place.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-xs text-slate-800 bg-slate-50 p-3 rounded-lg border border-slate-200">
              {enrollData.recovery_codes.map((code, idx) => (
                <div key={idx} className="bg-white px-2 py-1 rounded border border-slate-200 text-center select-all">
                  {code}
                </div>
              ))}
            </div>
          </div>

          {/* Step 3 */}
          <form onSubmit={handleConfirmMfa} className="space-y-3 bg-white p-4 rounded-lg border border-slate-200">
            <h4 className="text-sm font-bold text-slate-900">Step 3: Enter the 6-digit code to activate</h4>
            <p className="text-xs text-slate-600">
              Enter the verification code currently shown in your authenticator app to complete setup.
            </p>
            <div className="flex items-center space-x-3">
              <input
                type="text"
                pattern="[0-9]{6}"
                required
                placeholder="123456"
                value={confirmCode}
                onChange={(e) => setConfirmCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="input-field text-center font-mono text-lg tracking-[0.06em] w-36"
                autoFocus
              />
              <button
                type="submit"
                disabled={confirming || confirmCode.length < 6}
                className="btn btn-primary text-sm px-4 py-2"
              >
                {confirming ? "Activating..." : "Activate Two-Factor"}
              </button>
              <button
                type="button"
                onClick={() => setEnrollData(null)}
                className="btn btn-secondary text-sm px-4 py-2"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4 shadow-sm">
          <div className="flex items-start justify-between">
            <div className="space-y-1">
              <h3 className="font-semibold text-slate-900">Multi-Factor Authentication (TOTP)</h3>
              <p className="text-sm text-slate-600">
                Add an extra layer of security to your admin account by requiring a time-based verification code on every login.
              </p>
            </div>
            <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 border border-slate-300">
              Not Configured
            </span>
          </div>
          <form onSubmit={handleStartEnroll} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block text-xs font-medium text-slate-700 sm:w-64">
              Current password
              <input
                type="password"
                required
                autoComplete="current-password"
                value={enrollPassword}
                onChange={(e) => setEnrollPassword(e.target.value)}
                className="input mt-1 w-full text-sm"
                placeholder="Confirm it is you"
              />
            </label>
            <button type="submit" disabled={enrolling || !enrollPassword} className="btn btn-primary text-sm px-4 py-2">
              {enrolling ? "Preparing Setup..." : "Set up Two-Factor Authentication"}
            </button>
          </form>
        </div>
      )}

      {/* Disable Modal */}
      {showDisableModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-lg p-6 space-y-4 shadow-lg border border-slate-200">
            <h3 className="text-lg font-bold text-slate-900">Disable Multi-Factor Authentication</h3>
            <p className="text-sm text-slate-600">
              To disable Two-Factor Authentication, please enter your current account password to verify your identity.
            </p>
            <form onSubmit={handleDisableMfa} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  className="input-field w-full text-sm"
                  placeholder="Enter current password"
                  autoFocus
                />
              </div>
              <div className="flex justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDisableModal(false);
                    setDisablePassword("");
                  }}
                  className="btn btn-secondary text-sm px-4 py-2"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={disabling || !disablePassword}
                  className="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-sm transition-colors"
                >
                  {disabling ? "Disabling..." : "Confirm & Disable"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Security Architecture Details */}
      <div className="card space-y-3">
        <h3 className="font-semibold text-slate-900">Sessions & Document Signing Security</h3>
        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-600">
          <li>Session cookies are protected from direct JavaScript access via HttpOnly and SameSite flags.</li>
          <li>Password changes immediately invalidate all older staff and administrator refresh tokens.</li>
          <li>Documents use digital signatures (Ed25519) and registered file hashes to check integrity.</li>
          <li>Audit logs maintain an HMAC cryptographic chain to detect tampering.</li>
        </ul>
      </div>
    </section>
  );
}
