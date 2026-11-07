"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Lock, KeyRound, RefreshCw, WifiOff } from "lucide-react";
import VerificationResultCard from "@/components/verify/VerificationResultCard";
import ConfirmPaperCard from "@/components/verify/ConfirmPaperCard";
import VerificationQrModal from "@/components/verify/VerificationModal";
import { resolveApiBase } from "@/lib/api";
import { rememberVerification } from "@/lib/recent-verifications";
import { requestDocumentOtp, verifyDocument, verifyDocumentOtp, type VerifyData, type VerifyVia } from "@/lib/services/verification";
import { errorToUserMessage, toUserFacingError } from "@/lib/user-facing-errors";

import EvidenceSections, { Row, SectionLabel } from "@/components/verify/EvidenceSections";

function VerifyDetailPageContent() {
  const params = useParams();
  const documentId = params.documentId as string;
  // The DDVS pages add ?via=id or ?via=qr. Without it, the page was opened from a link: the QR code on a paper
  // (read by a phone camera) or a link someone shared.
  const searchParams = useSearchParams();
  const viaParam = searchParams.get("via");
  const via: VerifyVia = viaParam === "id" || viaParam === "qr" ? viaParam : "link";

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

    verifyDocument(id, undefined, controller.signal, via)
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
        <div className="card mx-auto max-w-md text-center space-y-5 animate-fade-in">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-lg border border-amber-200 bg-amber-50">
            <WifiOff className="h-8 w-8 text-amber-600" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800">Registry not responding</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              The DDVS registry is taking too long to respond. This is usually a temporary network issue — try again in a moment.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => { retryCountRef.current += 1; loadDocument(documentId); }}
              className="btn btn-primary gap-2"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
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
        <div className="card mx-auto max-w-md text-center space-y-5 animate-fade-in">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
            <WifiOff className="h-8 w-8 text-slate-500" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800">Could not verify this document</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">{toUserFacingError(error, "verify")}</p>
            <p className="mt-3 text-xs text-slate-400">
              If the service is working, a wrong ID returns a red <strong>NOT FOUND</strong> result — not this screen. This usually means the device could not reach the DDVS server.
            </p>
          </div>
          <Link href="/verify" className="btn btn-outline">Try again</Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container-page" role="status" aria-live="polite" aria-label="Checking document">
        <div className="mx-auto w-full max-w-2xl space-y-5">
          {/* Skeleton header */}
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="shimmer h-3 w-24 rounded" />
            <div className="shimmer h-5 w-32 rounded-md" />
          </div>
          {/* Skeleton result card */}
          <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="shimmer h-10 w-10 rounded-md" />
                <div className="space-y-1.5">
                  <div className="shimmer h-3 w-28 rounded" />
                  <div className="shimmer h-4 w-20 rounded" />
                </div>
              </div>
              <div className="shimmer h-6 w-24 rounded-full" />
            </div>
            <div className="space-y-2 pt-2">
              <div className="shimmer h-6 w-48 rounded" />
              <div className="shimmer h-3 w-full rounded" />
              <div className="shimmer h-3 w-3/4 rounded" />
            </div>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <div
              className="h-4 w-4 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-500">
              {isSlow ? (
                <span className="text-amber-600">Taking longer than usual — please keep this page open.</span>
              ) : (
                "Checking against the DDVS registry…"
              )}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const showDetails = !["NOT_FOUND", "TAMPERED", "ISSUER_SUSPENDED", "KEY_REVOKED", "STORAGE_UNAVAILABLE", "RATE_LIMITED"].includes(data.status);
  const officialPdfUrl = data.stamped_pdf_url
    ? `${resolveApiBase()}/verification/${encodeURIComponent(data.public_document_id)}/pdf`
    : null;

  return (
    <div className="container-page">
      <div className="mx-auto w-full max-w-2xl space-y-5 animate-fade-in">
        <Link
          href="/verify"
          className="tap inline-flex items-center gap-1 text-sm font-medium text-slate-500 transition-colors hover:text-brand-700 print:hidden"
        >
          ← Verify another
        </Link>

        {/* Upgraded Verification Result Card */}
        <VerificationResultCard
          data={data}
          onOpenQrModal={() => setIsQrModalOpen(true)}
          lookedUp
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
          <div className="space-y-6 rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
            {data.details_locked ? (
              <>
                <EvidenceSections data={data} />

                <section className="rounded-md border border-slate-200 bg-slate-50 p-4 sm:p-5" aria-labelledby="locked-heading">
                  <div className="flex items-start gap-3">
                    <Lock className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                    <div>
                      <h2 id="locked-heading" className="text-base font-semibold text-slate-900">
                        Full details are protected
                      </h2>
                      <p className="mt-1 text-sm leading-relaxed text-slate-600">
                        This credential is valid. The holder&apos;s transcript and grades are only shown to someone with a
                        one-time code or the verification PIN.
                      </p>
                    </div>
                  </div>

                  {data.otp_available ? (
                    <div className="mt-4 border-t border-slate-200 pt-4">
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                        <KeyRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
                        Get a one-time code
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">
                        We email a 6-digit code to the address registered for this document. It is valid for 15 minutes.
                      </p>
                      <button
                        type="button"
                        disabled={isRequestingOtp}
                        onClick={handleRequestOtp}
                        className="btn btn-outline mt-3 px-3 py-2 text-xs"
                      >
                        {isRequestingOtp ? "Sending code..." : otpRequested ? "Send the code again" : "Email me a code"}
                      </button>
                      {otpRequested && (
                        <p className="mt-3 text-sm text-emerald-700" role="status">
                          Code sent to the registered email address.
                        </p>
                      )}
                      <form onSubmit={handleVerifyOtp} className="mt-4 flex max-w-xs gap-2">
                        <label htmlFor="otp-code" className="sr-only">
                          6-digit code
                        </label>
                        <input
                          id="otp-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          pattern="[0-9]{6}"
                          placeholder="6-digit code"
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                          className="input w-full text-center font-mono font-semibold tracking-[0.06em] placeholder:font-sans placeholder:tracking-normal"
                          required
                        />
                        <button type="submit" disabled={isUnlocking} className="btn btn-primary whitespace-nowrap px-4 text-xs">
                          {isUnlocking ? "Checking..." : "Unlock"}
                        </button>
                      </form>
                      {unlockError && (
                        <p className="mt-3 text-sm font-medium text-rose-700" role="alert">
                          {unlockError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="mt-4 border-t border-slate-200 pt-4">
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                        <Lock className="h-4 w-4 text-slate-500" aria-hidden="true" />
                        Enter the 6-digit PIN
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">
                        Use the verification PIN printed on the holder&apos;s credential letter.
                      </p>
                      <form onSubmit={handleUnlock} className="mt-3 flex max-w-xs gap-2">
                        <label htmlFor="verification-pin" className="sr-only">
                          6-digit PIN
                        </label>
                        <input
                          id="verification-pin"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          pattern="[0-9]{6}"
                          placeholder="6-digit PIN"
                          value={pinInput}
                          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
                          className="input w-full text-center font-mono font-semibold tracking-[0.06em] placeholder:font-sans placeholder:tracking-normal"
                          required
                        />
                        <button type="submit" disabled={isUnlocking} className="btn btn-primary whitespace-nowrap px-4 text-xs">
                          {isUnlocking ? "Unlocking..." : "Unlock"}
                        </button>
                      </form>
                      {unlockError && (
                        <p className="mt-3 text-sm font-medium text-rose-700" role="alert">
                          {unlockError}
                        </p>
                      )}
                      {data.institution_name && (
                        <p className="mt-3 text-sm text-slate-600">
                          {data.institution_email ? (
                            <a
                              href={`mailto:${data.institution_email}?subject=Request Verification PIN for document ${data.public_document_id}&body=Hello,%0A%0AI need the verification PIN for document ID: ${data.public_document_id}%0A%0AThank you.`}
                              className="font-semibold text-brand-700 underline hover:text-brand-900"
                            >
                              Contact {data.institution_name}
                            </a>
                          ) : (
                            <span className="font-semibold">Contact {data.institution_name}</span>
                          )}{" "}
                          to request access.
                        </p>
                      )}
                    </div>
                  )}
                </section>
              </>
            ) : (
              <>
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
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">PDF Integrity Hash (SHA-256)</p>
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
          </div>
        )}

        {data.status === "VERIFIED" && <ConfirmPaperCard documentId={data.public_document_id} />}

        {/* Dispute option */}
        {data.status === "REVOKED" && (
          <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">Are you the document holder?</p>
            <p className="mt-1">
              If you believe this revocation is incorrect, you can flag it as disputed.
            </p>
            <Link
              href={`/verify/${encodeURIComponent(data.public_document_id)}/dispute`}
              className="btn btn-outline mt-3 text-xs"
            >
              Flag as disputed
            </Link>
          </div>
        )}

        <div className="flex justify-center pt-2 print:hidden">
          <Link href="/verify" className="btn btn-outline text-sm">
            Verify another document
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
    <div className="container-page">
      <div className="mx-auto w-full max-w-2xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="shimmer h-3 w-20 rounded" />
          <div className="shimmer h-5 w-32 rounded-md" />
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="shimmer h-10 w-10 rounded-md" />
              <div className="space-y-1.5">
                <div className="shimmer h-3 w-28 rounded" />
                <div className="shimmer h-4 w-20 rounded" />
              </div>
            </div>
            <div className="shimmer h-6 w-24 rounded-full" />
          </div>
          <div className="space-y-2 pt-2">
            <div className="shimmer h-6 w-48 rounded" />
            <div className="shimmer h-3 w-full rounded" />
            <div className="shimmer h-3 w-3/4 rounded" />
          </div>
        </div>
      </div>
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
