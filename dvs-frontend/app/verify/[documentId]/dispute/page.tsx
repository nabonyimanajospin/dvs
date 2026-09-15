"use client";

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import {
  verifyDocument,
  requestDocumentOtp,
  verifyDocumentOtp,
  type VerifyData,
} from "@/lib/services/verification";
import { errorToUserMessage, toUserFacingError } from "@/lib/user-facing-errors";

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
      setUnlockError("Verification PIN must be 6 digits.");
      return;
    }
    setIsUnlocking(true);
    setUnlockError(null);
    try {
      const updatedData = await verifyDocument(documentId, pinInput);
      setData(updatedData);
      if (updatedData.details_locked) {
        setUnlockError("Incorrect Verification PIN.");
      } else {
        setPinInput("");
      }
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : "Unlock failed");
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
      setUnlockError(err instanceof Error ? err.message : "Failed to request OTP code");
    } finally {
      setIsRequestingOtp(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpInput.length !== 6) {
      setUnlockError("Verification code must be 6 digits.");
      return;
    }
    if (!otpChallengeId) {
      setUnlockError("Please request a new verification code first.");
      return;
    }
    setIsUnlocking(true);
    setUnlockError(null);
    try {
      const updatedData = await verifyDocumentOtp(documentId, otpInput, otpChallengeId);
      setData(updatedData);
      if (updatedData.details_locked) {
        setUnlockError("Incorrect or expired verification code.");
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
      setError("Please provide your contact email so the institution can reach you.");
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
          token: data?.proof_access_token || null,
        }),
      });
      if (!res.success) throw new Error(res.error?.message || "Failed to submit dispute");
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
          <h1 className="mt-3 text-xl font-bold text-slate-700">Could not load dispute</h1>
          <p className="mt-2 text-sm text-slate-500">{toUserFacingError(error, "verify")}</p>
          <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline mt-4">
            Back to Document
          </Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          <p className="text-slate-400 text-sm animate-pulse">Loading document status...</p>
        </div>
      </div>
    );
  }

  if (data.status !== "REVOKED") {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          
          <h1 className="mt-3 text-xl font-bold text-slate-700">Cannot Dispute Document</h1>
          <p className="mt-2 text-sm text-slate-500">
            Only revoked documents can be disputed. Current document status is: <strong className="text-blue-700">{data.status}</strong>.
          </p>
          <div className="mt-6">
            <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline">
              Back to Document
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
          
          <h1 className="mt-3 text-2xl font-bold text-orange-800">Dispute Submitted</h1>
          <p className="mt-3 text-slate-600">
            Your dispute has been recorded. Anyone verifying this document will now see
            that the revocation is being contested.
          </p>
          <p className="mt-2 text-sm text-slate-500">
            Contact the issuing institution directly to resolve this matter.
          </p>
          <div className="mt-6">
            <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline">
              Back to Document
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
          
          <h1 className="mt-3 text-2xl font-bold text-orange-800">Dispute This Revocation</h1>
          <p className="mt-3 text-slate-600">
            Document ID: <span className="font-mono text-sm">{documentId}</span>
          </p>
          <p className="mt-3 text-sm text-slate-500">
            By submitting this dispute, you are stating that you believe the revocation
            of this document is incorrect.
          </p>
        </div>

        {data.details_locked ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600 text-xl font-bold">
                
              </div>
              <div>
                <h3 className="text-sm font-semibold text-amber-900">Verification Required</h3>
                <p className="mt-1 text-xs text-amber-700">
                  You must verify your identity as the document owner to proceed with this dispute.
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
                    {isRequestingOtp ? "Requesting..." : otpRequested ? "Resend Code" : "Request Code"}
                  </button>
                  {otpRequested && (
                    <p className="text-xs text-slate-600">
                      A one-time code has been sent to the registered email address.
                    </p>
                  )}
                  <form onSubmit={handleVerifyOtp} className="mx-auto flex max-w-xs gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      pattern="[0-9]{6}"
                      placeholder="Verification code"
                      aria-label="Verification code"
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                      className="input text-center font-mono font-bold tracking-widest placeholder:tracking-normal w-full"
                      required
                    />
                    <button type="submit" disabled={isUnlocking} className="btn btn-primary px-4 whitespace-nowrap">
                      {isUnlocking ? "Verifying..." : "Verify"}
                    </button>
                  </form>
                </>
              ) : (
                <form onSubmit={handleUnlock} className="mx-auto flex max-w-xs gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    placeholder="PIN"
                    aria-label="Verification PIN"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
                    className="input text-center font-mono font-bold tracking-widest placeholder:tracking-normal w-full"
                    required
                  />
                  <button type="submit" disabled={isUnlocking} className="btn btn-primary px-4 whitespace-nowrap">
                    {isUnlocking ? "Unlocking..." : "Unlock"}
                  </button>
                </form>
              )}

              {unlockError && <p className="text-xs font-semibold text-red-600">{unlockError}</p>}
            </div>
            <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline w-full text-center">
              Cancel
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {error && <p role="alert" className="text-sm text-red-700">{toUserFacingError(error, "verify")}</p>}
            <label className="block text-sm font-medium text-slate-700">
              Your contact email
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
              {loading ? "Submitting..." : "Confirm — Flag as Disputed"}
            </button>
            <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline w-full text-center">
              Cancel
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
