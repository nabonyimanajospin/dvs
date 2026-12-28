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
import { useLanguage } from "@/lib/i18n/LanguageProvider";

function VerifyDetailPageContent() {
  const { t, lang } = useLanguage();
  const dateLocale = lang === "fr" ? "fr-FR" : lang === "rw" ? "rw-RW" : "en-GB";
  const params = useParams();
  const documentId = params.documentId as string;
  // The DDVS pages add ?via=id or ?via=qr. Without it, the page was opened from a link: the QR code on a paper
  // (read by a phone camera) or a link someone shared.
  const searchParams = useSearchParams();
  const viaParam = searchParams.get("via");
  const via: VerifyVia = viaParam === "id" || viaParam === "qr" ? viaParam : "link";

  const [data, setData] = useState<VerifyData | null>(null);
  // The number as it is registered: a person may have typed it in small letters.
  const registeredId = data?.public_document_id || documentId;
  const [error, setError] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [isRequestingOtp, setIsRequestingOtp] = useState(false);
  const [otpRequested, setOtpRequested] = useState(false);
  const [hasCode, setHasCode] = useState(false);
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
      setUnlockError(t("result.pinDigits"));
      return;
    }
    setIsUnlocking(true);
    setUnlockError(null);
    try {
      const updatedData = await verifyDocument(registeredId, pinInput);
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
      const result = await requestDocumentOtp(registeredId);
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
      const updatedData = await verifyDocumentOtp(registeredId, otpInput, otpChallengeId);
      setData(updatedData);
      if (updatedData.details_locked) {
        setUnlockError(t("result.codeWrong"));
      } else {
        setOtpInput("");
        setOtpChallengeId(null);
      }
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : t("result.otpFailed"));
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
            <h1 className="text-xl font-bold text-slate-800">{t("result.slowTitle")}</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              {t("result.slowText")}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => { retryCountRef.current += 1; loadDocument(documentId); }}
              className="btn btn-primary gap-2"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              {t("result.tryAgain")}
            </button>
            <Link href="/verify" className="btn btn-outline">{t("result.backToVerify")}</Link>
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
            <h1 className="text-xl font-bold text-slate-800">{t("result.errorTitle")}</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">{toUserFacingError(error, "verify")}</p>
            <p className="mt-3 text-xs text-slate-400">
              {t("result.errorHelp")}
            </p>
          </div>
          <Link href="/verify" className="btn btn-outline">{t("result.tryAgain")}</Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container-page" role="status" aria-live="polite" aria-label={t("result.checkingAria")}>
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
                <span className="text-amber-600">{t("result.slow")}</span>
              ) : (
                t("result.checking")
              )}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const showPin = data.pin_available ?? !data.otp_available;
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
          {t("result.verifyAnotherShort")}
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
              {t("result.departmentMismatch", { department: data.department ?? "" })}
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
                        {t("result.protectedTitle")}
                      </h2>
                      <p className="mt-1 text-sm leading-relaxed text-slate-600">
                        {t("result.protectedText")}
                      </p>
                    </div>
                  </div>

                  {data.otp_available && (
                    <div className="mt-4 border-t border-slate-200 pt-4">
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                        <KeyRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
                        {t("result.otpTitle")}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">
                        {t("result.otpText")}
                      </p>
                      <button
                        type="button"
                        disabled={isRequestingOtp}
                        onClick={handleRequestOtp}
                        className="btn btn-outline mt-3 px-3 py-2 text-xs"
                      >
                        {isRequestingOtp ? t("result.sending") : otpRequested ? t("result.sendAgain") : t("result.emailMe")}
                      </button>
                      {otpRequested && (
                        <p className="mt-3 text-sm text-emerald-700" role="status">
                          {t("result.codeSent")}
                        </p>
                      )}
                      {/* The box for the code appears once there is a code to type. */}
                      {otpRequested || hasCode ? (
                        <form onSubmit={handleVerifyOtp} className="mt-4 flex max-w-xs gap-2">
                          <label htmlFor="otp-code" className="sr-only">
                            {t("result.codeLabel")}
                          </label>
                          <input
                            id="otp-code"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            pattern="[0-9]{6}"
                            placeholder={t("result.codeLabel")}
                            value={otpInput}
                            onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                            className="input w-full text-center font-mono font-semibold tracking-[0.06em] placeholder:font-sans placeholder:tracking-normal"
                            required
                          />
                          <button type="submit" disabled={isUnlocking} className="btn btn-primary whitespace-nowrap px-4 text-xs">
                            {isUnlocking ? t("result.checkingShort") : t("result.unlock")}
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setHasCode(true)}
                          className="tap mt-3 block text-sm font-medium text-brand-700 underline-offset-2 hover:underline"
                        >
                          {t("result.haveCode")}
                        </button>
                      )}
                    </div>
                  )}

                  {showPin && (
                    <div className="mt-4 border-t border-slate-200 pt-4">
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                        <Lock className="h-4 w-4 text-slate-500" aria-hidden="true" />
                        {t("result.pinTitle")}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">
                        {t("result.pinText")}
                      </p>
                      <form onSubmit={handleUnlock} className="mt-3 flex max-w-xs gap-2">
                        <label htmlFor="verification-pin" className="sr-only">
                          {t("result.pinLabel")}
                        </label>
                        <input
                          id="verification-pin"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          pattern="[0-9]{6}"
                          placeholder={t("result.pinLabel")}
                          value={pinInput}
                          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
                          className="input w-full text-center font-mono font-semibold tracking-[0.06em] placeholder:font-sans placeholder:tracking-normal"
                          required
                        />
                        <button type="submit" disabled={isUnlocking} className="btn btn-primary whitespace-nowrap px-4 text-xs">
                          {isUnlocking ? t("result.unlocking") : t("result.unlock")}
                        </button>
                      </form>
                    </div>
                  )}

                  {!data.otp_available && !showPin && (
                    <div className="mt-4 border-t border-slate-200 pt-4">
                      <h3 className="text-sm font-semibold text-slate-900">{t("result.noAccessTitle")}</h3>
                      <p className="mt-1 text-sm text-slate-600">{t("result.noAccessText")}</p>
                    </div>
                  )}

                  {unlockError && (
                    <p className="mt-3 text-sm font-medium text-rose-700" role="alert">
                      {unlockError}
                    </p>
                  )}

                  {!data.otp_available && data.institution_name && (
                        <p className="mt-3 text-sm text-slate-600">
                          {data.institution_email ? (
                            <a
                              href={`mailto:${data.institution_email}?subject=Access to document ${data.public_document_id}&body=Hello,%0A%0AI would like to see the full details of document ID: ${data.public_document_id}%0A%0AThank you.`}
                              className="font-semibold text-brand-700 underline hover:text-brand-900"
                            >
                              {t("result.contact", { institution: data.institution_name })}
                            </a>
                          ) : (
                            <span className="font-semibold">{t("result.contact", { institution: data.institution_name })}</span>
                          )}{" "}
                          {t("result.toRequest")}
                        </p>
                  )}
                </section>
              </>
            ) : (
              <>
                <EvidenceSections data={data} />

                {/* Record History */}
                {data.created_at && (
                  <div>
                    <SectionLabel>{t("result.history")}</SectionLabel>
                    <table className="w-full">
                      <tbody>
                        <Row
                          label={t("result.registered")}
                          value={new Date(data.created_at).toLocaleDateString(dateLocale, {
                            day: "numeric", month: "long", year: "numeric",
                          })}
                        />
                        <Row
                          label={t("result.lastModified")}
                          value={
                            data.last_modified_at ? (
                              <span className="text-amber-700">
                                {new Date(data.last_modified_at).toLocaleDateString(dateLocale, {
                                  day: "numeric", month: "long", year: "numeric",
                                })}
                              </span>
                            ) : (
                              <span className="text-green-700">{t("result.neverModified")}</span>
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
                    <SectionLabel>{t("result.validity")}</SectionLabel>
                    <table className="w-full">
                      <tbody>
                        {data.expires_at && (
                          <Row
                            label={t("result.expires")}
                            value={
                              <span className="text-amber-700">
                                {new Date(data.expires_at).toLocaleDateString(dateLocale, {
                                  day: "numeric", month: "long", year: "numeric",
                                })}
                              </span>
                            }
                          />
                        )}
                        {data.revoked_at && (
                          <Row
                            label={t("result.revokedOn")}
                            value={
                              <span className="text-red-700">
                                {new Date(data.revoked_at).toLocaleDateString(dateLocale, {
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
                    <SectionLabel>{t("result.officialDocument")}</SectionLabel>
                    <a
                      href={officialPdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-outline text-sm"
                    >
                      {t("result.viewPdf")}
                    </a>
                    <p className="mt-2 text-xs text-slate-400">
                      {t("result.officialCopy")}
                    </p>
                    {data.file_sha256 && (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-xs text-slate-400 hover:text-slate-600 select-none">
                          {t("result.technical")}
                        </summary>
                        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">{t("result.hashTitle")}</p>
                          <p className="font-mono text-xs text-slate-600 break-all">{data.file_sha256}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            {t("result.hashText")}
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
            <p className="font-semibold text-slate-900">{t("result.holderQuestion")}</p>
            <p className="mt-1">
              {t("result.disputeText")}
            </p>
            <Link
              href={`/verify/${encodeURIComponent(data.public_document_id)}/dispute`}
              className="btn btn-outline mt-3 text-xs"
            >
              {t("result.dispute")}
            </Link>
          </div>
        )}

        <div className="flex justify-center pt-2 print:hidden">
          <Link href="/verify" className="btn btn-outline text-sm">
            {t("result.verifyAnother")}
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
