"use client";

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CardSkeleton } from "@/components/Skeleton";
import { apiFetch } from "@/lib/api";
import {
  verifyDocument,
  requestDocumentOtp,
  verifyDocumentOtp,
  type VerifyData,
} from "@/lib/services/verification";
import { errorToUserMessage, toUserFacingError } from "@/lib/user-facing-errors";
import { useLanguage } from "@/lib/i18n/LanguageProvider";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code: string } | null;
};

export default function DisputePage({
  params,
}: {
  params: Promise<{ documentId: string }>;
}) {
  const { documentId } = use(params);
  const { t } = useLanguage();
  const [data, setData] = useState<VerifyData | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Dispute form state
  const [contactEmail, setContactEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  // OTP/PIN unlock states
  const [pinInput, setPinInput] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [isRequestingOtp, setIsRequestingOtp] = useState(false);
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const verifyRequestKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!documentId) return;
    if (verifyRequestKeyRef.current === documentId) return;

    verifyRequestKeyRef.current = documentId;
    setError(null);
    verifyDocument(documentId)
      .then((result) => {
        setData(result);
      })
      .catch((err) => setError(errorToUserMessage(err, "verify")));
  }, [documentId]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.length !== 6) {
      setUnlockError(t("result.pinDigits"));
      return;
    }
    setIsUnlocking(true);
    setUnlockError(null);
    try {
      const updatedData = await verifyDocument(documentId, pinInput);
      setData(updatedData);
      if (updatedData.details_locked) {
        setUnlockError(t("result.pinWrong"));
      } else {
        setPinInput("");
      }
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : t("result.unlockFailed"));
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleRequestOtp = async () => {
    setIsRequestingOtp(true);
    setUnlockError(null);
    try {
      const result = await requestDocumentOtp(documentId);
      setOtpChallengeId(result.challenge_id);
      setOtpRequested(true);
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : t("result.otpRequestFailed"));
    } finally {
      setIsRequestingOtp(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpInput.length !== 6) {
      setUnlockError(t("result.codeDigits"));
      return;
    }
    if (!otpChallengeId) {
      setUnlockError(t("result.requestFirst"));
      return;
    }
    setIsUnlocking(true);
    setUnlockError(null);
    try {
      const updatedData = await verifyDocumentOtp(documentId, otpInput, otpChallengeId);
      setData(updatedData);
      if (updatedData.details_locked) {
        setUnlockError(t("result.codeWrong"));
      } else {
        setOtpInput("");
        setOtpChallengeId(null);
      }
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : "OTP verification failed");
    } finally {
      setIsUnlocking(false);
    }
  };

  async function handleDispute() {
    if (!contactEmail.trim()) {
      setError(t("dispute.emailNeeded"));
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ApiEnvelope<{ status: string }>>(`/documents/${encodeURIComponent(documentId)}/dispute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contact_email: contactEmail.trim(),
        }),
      });
      if (!res.success) throw new Error(res.error?.message || t("dispute.failed"));
      setDone(true);
    } catch (err) {
      setError(errorToUserMessage(err, "verify"));
    } finally {
      setLoading(false);
    }
  }

  if (error && !data) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          <h1 className="mt-3 text-xl font-bold text-slate-700">{t("dispute.loadFailed")}</h1>
          <p className="mt-2 text-sm text-slate-500">{toUserFacingError(error, "verify")}</p>
          <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline mt-4">
            {t("dispute.back")}
          </Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container-page">
        <div className="mx-auto max-w-md" role="status" aria-label={t("dispute.loadingAria")}>
          <CardSkeleton />
        </div>
      </div>
    );
  }

  if (data.status !== "REVOKED") {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          
          <h1 className="mt-3 text-xl font-bold text-slate-700">{t("dispute.cannotTitle")}</h1>
          <p className="mt-2 text-sm text-slate-500">
            {t("dispute.cannotText")} <strong className="text-blue-700">{data.status}</strong>.
          </p>
          <div className="mt-6">
            <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline">
              {t("dispute.back")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          
          <h1 className="mt-3 text-2xl font-bold text-orange-800">{t("dispute.doneTitle")}</h1>
          <p className="mt-3 text-slate-600">
            {t("dispute.doneText")}
          </p>
          <p className="mt-2 text-sm text-slate-500">
            {t("dispute.doneContact")}
          </p>
          <div className="mt-6">
            <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline">
              {t("dispute.back")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-md space-y-6">
        <div className="text-center">
          
          <h1 className="mt-3 text-2xl font-bold text-orange-800">{t("dispute.title")}</h1>
          <p className="mt-3 text-slate-600">
            {t("dispute.documentId")} <span className="font-mono text-sm">{documentId}</span>
          </p>
          <p className="mt-3 text-sm text-slate-500">
            {t("dispute.statement")}
          </p>
        </div>

        {data.details_locked ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-6 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600 text-xl font-bold">
                
              </div>
              <div>
                <h3 className="text-sm font-semibold text-amber-900">{t("dispute.verifyTitle")}</h3>
                <p className="mt-1 text-xs text-amber-700">
                  {t("dispute.verifyText")}
                </p>
              </div>

              {data.otp_available ? (
                <>
                  <button
                    type="button"
                    disabled={isRequestingOtp}
                    onClick={handleRequestOtp}
                    className="btn btn-primary mx-auto"
                  >
                    {isRequestingOtp ? t("dispute.requesting") : otpRequested ? t("dispute.resend") : t("dispute.request")}
                  </button>
                  {otpRequested && (
                    <p className="text-xs text-slate-600">
                      {t("dispute.codeSent")}
                    </p>
                  )}
                  <form onSubmit={handleVerifyOtp} className="mx-auto flex max-w-xs gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      pattern="[0-9]{6}"
                      placeholder={t("dispute.code")}
                      aria-label={t("dispute.code")}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                      className="input text-center font-mono font-bold tracking-[0.06em] placeholder:tracking-normal w-full"
                      required
                    />
                    <button type="submit" disabled={isUnlocking} className="btn btn-primary px-4 whitespace-nowrap">
                      {isUnlocking ? t("dispute.verifying") : t("dispute.verify")}
                    </button>
                  </form>
                </>
              ) : data.pin_available === false ? (
                <p className="text-sm text-amber-900">{t("result.noAccessText")}</p>
              ) : (
                <form onSubmit={handleUnlock} className="mx-auto flex max-w-xs gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    placeholder={t("dispute.pinPlaceholder")}
                    aria-label={t("dispute.pinAria")}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
                    className="input text-center font-mono font-bold tracking-[0.06em] placeholder:tracking-normal w-full"
                    required
                  />
                  <button type="submit" disabled={isUnlocking} className="btn btn-primary px-4 whitespace-nowrap">
                    {isUnlocking ? t("result.unlocking") : t("result.unlock")}
                  </button>
                </form>
              )}

              {unlockError && <p className="text-xs font-semibold text-red-600">{unlockError}</p>}
            </div>
            <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline w-full text-center">
              {t("dispute.cancel")}
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {error && <p role="alert" className="text-sm text-red-700">{toUserFacingError(error, "verify")}</p>}
            <label className="block text-sm font-medium text-slate-700">
              {t("dispute.email")}
              <input
                type="email"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-orange-400 focus:outline-none"
                placeholder="you@example.com"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                disabled={loading}
              />
            </label>
            <button
              className="btn btn-primary w-full"
              onClick={handleDispute}
              disabled={loading}
              type="button"
            >
              {loading ? t("dispute.submitting") : t("dispute.confirm")}
            </button>
            <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline w-full text-center">
              {t("dispute.cancel")}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
