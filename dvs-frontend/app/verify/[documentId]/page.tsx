"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Lock, KeyRound, RefreshCw, WifiOff } from "lucide-react";
import InstitutionLogo from "@/components/InstitutionLogo";
import VerificationResultCard from "@/components/verify/VerificationResultCard";
import VerificationQrModal from "@/components/verify/VerificationModal";
import { resolveApiBase } from "@/lib/api";
import { rememberVerification } from "@/lib/recent-verifications";
import { requestDocumentOtp, verifyDocument, verifyDocumentOtp, type VerifyData } from "@/lib/services/verification";
import { errorToUserMessage, toUserFacingError } from "@/lib/user-facing-errors";

import ConfidenceIndicators from "@/components/verify/ConfidenceIndicators";
import HashTamperSeal from "@/components/verify/HashTamperSeal";
import EvidenceSections, { Row, SectionLabel } from "@/components/verify/EvidenceSections";

function VerifyDetailPageContent() {
  const params = useParams();
  const documentId = params.documentId as string;

  const [data, setData] = useState<VerifyData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [isRequestingOtp, setIsRequestingOtp] = useState(false);
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isTimedOut, setIsTimedOut] = useState(false);
  const [isSlow, setIsSlow] = useState(false);
  const retryCountRef = useRef(0);

  const loadDocument = (id: string) => {
    let cancelled = false;
    setError(null);
    setData(null);
    setIsTimedOut(false);
    setIsSlow(false);
    setOtpRequested(false);
    setOtpInput("");
    setOtpChallengeId(null);
    setPinInput("");
    setUnlockError(null);

    const controller = new AbortController();
    const slowTimer = setTimeout(() => { if (!cancelled) setIsSlow(true); }, 5000);
    const timeoutTimer = setTimeout(() => { if (!cancelled) setIsTimedOut(true); }, 18000);

    verifyDocument(id, undefined, controller.signal)
      .then((result) => {
        if (cancelled) return;
        clearTimeout(slowTimer);
        clearTimeout(timeoutTimer);
        setData(result);
        rememberVerification(result.public_document_id || id);
      })
      .catch((err) => {
        if (cancelled || err?.name === "AbortError") return;
        clearTimeout(slowTimer);
        clearTimeout(timeoutTimer);
        setError(errorToUserMessage(err, "verify"));
      });

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(slowTimer);
      clearTimeout(timeoutTimer);
    };
  };

  useEffect(() => {
    if (!documentId) return;
    return loadDocument(documentId);
  // eslint-disable-next-line react-hooks/exhaustive-deps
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

  if (isTimedOut && !data && !error) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-xl text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 border border-amber-100">
            <WifiOff className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-slate-800">Taking too long</h1>
          <p className="text-sm text-slate-500">
            The DDVS registry is not responding. This is usually a temporary network issue.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => { retryCountRef.current += 1; loadDocument(documentId); }}
              className="btn btn-primary gap-2"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try Again
            </button>
            <Link href="/verify" className="btn btn-outline">← Back to Verify</Link>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-xl text-center">
          <h1 className="mt-3 text-xl font-bold text-slate-700">Could not verify this document</h1>
          <p className="mt-2 text-sm text-slate-500">{toUserFacingError(error, "verify")}</p>
          <p className="mt-3 text-xs text-slate-400">
            If you entered a wrong ID and the service is working, you should see a red <strong>NOT VALID</strong> result
            instead of this message. This screen usually means the phone could not reach the DDVS server.
          </p>
          <Link href="/verify" className="btn btn-outline mt-4">Try Again</Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container-page" role="status" aria-live="polite" aria-label="Checking document">
        <div className="card mx-auto max-w-2xl space-y-4 text-center">
          <div
            className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600"
            aria-hidden="true"
          />
          <div>
            <p className="text-base font-semibold text-slate-700">Checking document…</p>
            {isSlow ? (
              <p className="mt-1 text-sm text-amber-600 font-medium">
                This is taking longer than usual — please keep this page open.
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-500">
                Matching the ID against the DDVS registry.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  const showDetails = !["NOT_FOUND", "TAMPERED", "ISSUER_SUSPENDED", "STORAGE_UNAVAILABLE", "RATE_LIMITED"].includes(data.status);
  const officialPdfUrl = data.stamped_pdf_url
    ? `${resolveApiBase()}/verification/${encodeURIComponent(data.public_document_id)}/pdf`
    : null;

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-xl p-5 sm:p-6 space-y-5 shadow-sm">
        {/* Top Header Bar: Back link + Document ID Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <Link
            href="/verify"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-brand-700 transition-colors"
          >
            ← Verify another
          </Link>
          <span className="font-mono text-xs font-semibold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700">
            {data.public_document_id}
          </span>
        </div>

        {/* Upgraded Verification Result Card */}
        <VerificationResultCard
          data={data}
          onOpenQrModal={() => setIsQrModalOpen(true)}
        />

        {/* Department mismatch warning */}
        {data.status === "VERIFIED" && !data.details_locked && data.department_mismatch && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-700">
            <span className="font-semibold">
              Note: Document department ({data.department}) differs from the student profile.
            </span>
          </div>
        )}

        {showDetails && (
          <>
            {data.details_locked ? (
              <>
                <EvidenceSections data={data} />

                <div className="space-y-4">
                  <div className="rounded-2xl border border-amber-200/90 bg-gradient-to-b from-amber-50 to-white p-5 text-center shadow-sm">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 shadow-sm border border-amber-200 mb-2">
                      <Lock className="w-6 h-6" />
                    </div>
                    <h3 className="text-sm font-bold text-amber-950">Protected Document Details</h3>
                    <p className="mt-1 text-xs text-amber-800/90 max-w-sm mx-auto">
                      This record is active and verified, but detailed transcript and grade data are protected for student privacy. Enter a verification PIN or one-time code to reveal full evidence.
                    </p>
                  </div>

                  {data.otp_available && (
                    <div className="rounded-2xl border border-amber-200/80 bg-white p-5 text-center shadow-sm">
                      <div className="flex items-center justify-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-800 mb-1">
                        <KeyRound className="w-4 h-4 text-amber-600" />
                        <span>Instant Verification Code</span>
                      </div>
                      <p className="text-xs text-slate-600 max-w-xs mx-auto">
                        Request a 6-digit one-time code dispatched directly to the registered institution or holder inbox.
                      </p>
                      <button
                        type="button"
                        disabled={isRequestingOtp}
                        onClick={handleRequestOtp}
                        className="btn btn-primary mx-auto mt-4 text-xs font-semibold py-2 px-4 shadow-sm"
                      >
                        {isRequestingOtp ? "Sending code..." : otpRequested ? "Resend Code" : "Request Verification Code"}
                      </button>
                      {otpRequested && (
                        <p className="mt-3 text-xs text-emerald-700 font-medium">
                          ✓ A 6-digit code was sent to the registered email address. Valid for 15 minutes.
                        </p>
                      )}
                      <form onSubmit={handleVerifyOtp} className="mx-auto mt-4 flex max-w-xs gap-2">
                        <input
                          type="text"
                          maxLength={6}
                          pattern="[0-9]{6}"
                          placeholder="6-digit code"
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                          className="input text-center font-mono font-bold tracking-widest placeholder:tracking-normal w-full"
                          required
                        />
                        <button type="submit" disabled={isUnlocking} className="btn btn-primary px-4 whitespace-nowrap text-xs">
                          {isUnlocking ? "Checking..." : "Unlock"}
                        </button>
                      </form>
                      {unlockError && <p className="mt-3 text-xs font-semibold text-rose-600">{unlockError}</p>}
                    </div>
                  )}

                  {!data.otp_available && data.details_locked && (
                    <div className="rounded-2xl border border-amber-200/80 bg-white p-5 text-center shadow-sm">
                      <div className="flex items-center justify-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-800 mb-1">
                        <Lock className="w-4 h-4 text-amber-600" />
                        <span>Unlock with 6-Digit PIN</span>
                      </div>
                      <p className="text-xs text-slate-600 max-w-xs mx-auto">
                        Enter the official verification PIN issued on the recipient&apos;s physical credential letter.
                      </p>
                      <form onSubmit={handleUnlock} className="mx-auto mt-4 flex max-w-xs gap-2">
                        <input
                          type="text"
                          maxLength={6}
                          pattern="[0-9]{6}"
                          placeholder="6-digit PIN"
                          value={pinInput}
                          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
                          className="input text-center font-mono font-bold tracking-widest placeholder:tracking-normal w-full"
                          required
                        />
                        <button type="submit" disabled={isUnlocking} className="btn btn-primary px-4 whitespace-nowrap text-xs">
                          {isUnlocking ? "Unlocking..." : "Unlock"}
                        </button>
                      </form>
                      {unlockError && <p className="mt-3 text-xs font-semibold text-rose-600">{unlockError}</p>}
                      {data.institution_name && (
                        <p className="mt-3 text-xs text-amber-700">
                          {data.institution_email ? (
                            <a
                              href={`mailto:${data.institution_email}?subject=Request Verification PIN for document ${data.public_document_id}&body=Hello,%0A%0AI need the verification PIN for document ID: ${data.public_document_id}%0A%0AThank you.`}
                              className="underline font-semibold hover:text-amber-900"
                            >
                              Contact {data.institution_name}
                            </a>
                          ) : (
                            <span className="font-semibold">Contact {data.institution_name}</span>
                          )}{" "}
                          to request verification access.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <ConfidenceIndicators data={data} />
                <HashTamperSeal hash={data.file_sha256} />
                <EvidenceSections data={data} />

                {/* Record History */}
                {data.created_at && (
                  <div>
                    <SectionLabel>Record History</SectionLabel>
                    <table className="w-full">
                      <tbody>
                        <Row
                          label="Registered"
                          value={new Date(data.created_at).toLocaleDateString("en-GB", {
                            day: "numeric", month: "long", year: "numeric",
                          })}
                        />
                        <Row
                          label="Last Modified"
                          value={
                            data.last_modified_at ? (
                              <span className="text-amber-700">
                                {new Date(data.last_modified_at).toLocaleDateString("en-GB", {
                                  day: "numeric", month: "long", year: "numeric",
                                })}
                              </span>
                            ) : (
                              <span className="text-green-700">Never modified</span>
                            )
                          }
                        />
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Expiry / Revocation */}
                {(data.expires_at || data.revoked_at) && (
                  <div>
                    <SectionLabel>Validity</SectionLabel>
                    <table className="w-full">
                      <tbody>
                        {data.expires_at && (
                          <Row
                            label="Expires"
                            value={
                              <span className="text-amber-700">
                                {new Date(data.expires_at).toLocaleDateString("en-GB", {
                                  day: "numeric", month: "long", year: "numeric",
                                })}
                              </span>
                            }
                          />
                        )}
                        {data.revoked_at && (
                          <Row
                            label="Revoked On"
                            value={
                              <span className="text-red-700">
                                {new Date(data.revoked_at).toLocaleDateString("en-GB", {
                                  day: "numeric", month: "long", year: "numeric",
                                })}
                              </span>
                            }
                          />
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Official PDF */}
                {officialPdfUrl && (
                  <div>
                    <SectionLabel>Official Document</SectionLabel>
                    <a
                      href={officialPdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-outline text-sm"
                    >
                      View Official Document PDF
                    </a>
                    <p className="mt-2 text-xs text-slate-400">
                      This is the institution&apos;s official copy stored in DDVS — not the holder&apos;s personal copy.
                    </p>
                    {data.file_sha256 && (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-xs text-slate-400 hover:text-slate-600 select-none">
                          Technical details (for auditors)
                        </summary>
                        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-1">PDF Integrity Hash (SHA-256)</p>
                          <p className="font-mono text-xs text-slate-600 break-all">{data.file_sha256}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            Download the PDF and compute its SHA-256 hash to independently confirm the file has not been replaced.
                          </p>
                        </div>
                      </details>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* Dispute option */}
        {data.status === "REVOKED" && (
          <div className="rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-800">
            <p className="font-semibold">Are you the document holder?</p>
            <p className="mt-1">
              If you believe this revocation is incorrect, you can flag it as disputed.
            </p>
            <Link
              href={`/verify/${encodeURIComponent(data.public_document_id)}/dispute`}
              className="mt-3 inline-block btn btn-outline text-orange-700 border-orange-400 text-xs"
            >
              Flag as Disputed
            </Link>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {data.status === "VERIFIED" && (
            <Link href="/verify" className="btn btn-outline text-sm">
              Verify Another Document
            </Link>
          )}
          <Link href="/" className="btn btn-outline text-sm">
            ← Back Home
          </Link>
        </div>
      </div>

      {/* Interactive Mobile Verification QR Modal */}
      <VerificationQrModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        documentId={data.public_document_id}
        institutionName={data.institution_name}
        holderName={data.holder_name}
      />
    </div>
  );
}

function VerifyDetailFallback() {
  return (
    <div className="container-page py-10">
      <div className="animate-pulse text-slate-500">Loading verification result...</div>
    </div>
  );
}

export default function VerifyDetailPage() {
  return (
    <Suspense fallback={<VerifyDetailFallback />}>
      <VerifyDetailPageContent />
    </Suspense>
  );
}
