"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  ShieldAlert,
  FileQuestion,
  Ban,
  CalendarClock,
  Scale,
  AlertTriangle,
  Copy,
  Check,
  QrCode,
  FileText,
  Printer,
  ExternalLink,
  ChevronDown,
  Share2,
  RefreshCw,
  ArrowRight,
} from "lucide-react";
import InstitutionLogo from "@/components/InstitutionLogo";
import { resolveApiBase } from "@/lib/api";
import { verifyHref, type VerifyData } from "@/lib/services/verification";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { isMessageKey, type MessageKey } from "@/lib/i18n/messages";

type VerificationResultCardProps = {
  data: VerifyData;
  onOpenQrModal?: () => void;
  /** Set when the record was looked up by its number (typed, scanned or opened from a link), not by uploading a file. */
  lookedUp?: boolean;
};

// A scan or a typed number finds the record; it cannot read the paper someone is holding. Saying "this document is
// genuine" there invites trusting a fake paper that carries a copied QR code, so the wording is about the record.
// (the words are card.lookedUpTitle and card.lookedUpDescription in lib/i18n/messages.ts)

type Tone = "success" | "danger" | "warning" | "neutral" | "info";

// Wording is plain on purpose: a person at a front desk or a hiring office reads this, not an engineer.
export const STATUS_CONFIG: Record<
  string,
  {
    tone: Tone;
    label: string;
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  VERIFIED: {
    tone: "success",
    label: "Genuine",
    title: "This document is genuine.",
    description: "It was issued by the institution named below and has not been changed since.",
    icon: ShieldCheck,
  },
  NOT_FOUND: {
    tone: "neutral",
    label: "Not found",
    title: "We could not find this document.",
    description:
      "No document with this number is registered here. That can mean a typing mistake, or that it was never registered.",
    icon: FileQuestion,
  },
  TAMPERED: {
    tone: "danger",
    label: "Does not match",
    title: "This file is not the original.",
    description:
      "It differs from what the institution registered, so it has been altered or replaced. Please do not rely on it.",
    icon: ShieldAlert,
  },
  PRINT_COPY: {
    tone: "info",
    label: "Print copy",
    title: "This is a print copy, not an issued file.",
    description:
      "DDVS joined several documents into this one file so they could be printed on paper. No holder was given this file, so it cannot be confirmed by upload. Check each document by its number below.",
    icon: Printer,
  },
  REVOKED: {
    tone: "danger",
    label: "Withdrawn",
    title: "This document has been withdrawn.",
    description: "The institution that issued it has cancelled it, so it is no longer valid.",
    icon: Ban,
  },
  REPLACED: {
    tone: "info",
    label: "Replaced",
    title: "This document has been replaced.",
    description:
      "The institution issued a corrected version, so this one is no longer valid. Check the new document instead.",
    icon: RefreshCw,
  },
  EXPIRED: {
    tone: "warning",
    label: "Expired",
    title: "This document has expired.",
    description: "It was genuine, but its validity period has ended. The holder needs a renewed copy.",
    icon: CalendarClock,
  },
  DISPUTED: {
    tone: "info",
    label: "Under review",
    title: "This document is being reviewed.",
    description:
      "The issuing institution is looking into it. Please ask the institution directly before relying on it.",
    icon: Scale,
  },
  ISSUER_ARCHIVED: {
    tone: "warning",
    label: "Genuine, issuer closed",
    title: "Genuine when it was issued.",
    description:
      "The issuer is archived and no longer on the platform, so this credential can't be confirmed as current.",
    icon: AlertTriangle,
  },
  KEY_REVOKED: {
    tone: "danger",
    label: "Cannot be confirmed",
    title: "We can't confirm this document.",
    description: "The issuer's signing key has been withdrawn, so its signature can no longer be trusted.",
    icon: ShieldAlert,
  },
  ISSUER_SUSPENDED: {
    tone: "danger",
    label: "Issuer suspended",
    title: "The issuer is currently suspended.",
    description:
      "The institution is not allowed to issue documents on DDVS right now. Please don't rely on this one until it is reinstated.",
    icon: AlertTriangle,
  },
  RATE_LIMITED: {
    tone: "warning",
    label: "Please wait",
    title: "Too many checks in a short time.",
    description: "Wait a minute, then try again.",
    icon: CalendarClock,
  },
  STORAGE_UNAVAILABLE: {
    tone: "warning",
    label: "Temporary problem",
    title: "We couldn't finish the check.",
    description: "Our file storage didn't answer just now. This is not a sign of tampering. Please try again shortly.",
    icon: AlertTriangle,
  },
};

// The seal is the first thing the eye lands on, so each outcome gets its own colour family.
const TONE_STYLES: Record<Tone, { tint: string; seal: string; ring: string; word: string; pill: string }> = {
  success: { tint: "from-emerald-50", seal: "bg-emerald-600", ring: "ring-emerald-100", word: "text-emerald-800", pill: "bg-emerald-100 text-emerald-900" },
  danger: { tint: "from-rose-50", seal: "bg-rose-700", ring: "ring-rose-100", word: "text-rose-800", pill: "bg-rose-100 text-rose-900" },
  warning: { tint: "from-amber-50", seal: "bg-amber-600", ring: "ring-amber-100", word: "text-amber-800", pill: "bg-amber-100 text-amber-900" },
  info: { tint: "from-indigo-50", seal: "bg-indigo-700", ring: "ring-indigo-100", word: "text-indigo-800", pill: "bg-indigo-100 text-indigo-900" },
  neutral: { tint: "from-slate-100", seal: "bg-slate-600", ring: "ring-slate-200", word: "text-slate-700", pill: "bg-slate-200 text-slate-800" },
};

/** What a person should do next, when the answer is not a plain yes. */
const NEXT_STEPS: Partial<Record<string, MessageKey[]>> = {
  NOT_FOUND: ["card.stepNotFound1", "card.stepNotFound2", "card.stepNotFound3", "card.stepNotFound4"],
  TAMPERED: ["card.stepTampered1", "card.stepTampered2"],
};

// An uploaded file that names a real document but is not the issued file. It may be forged, or only re-saved or
// compressed by an app on the way, so the answer is "not this copy", and the document itself can still be checked.
// (the words are card.fileDiffersTitle and card.fileDiffersDescription in lib/i18n/messages.ts)
const FILE_DIFFERS_STEPS: MessageKey[] = ["card.stepDiffers1", "card.stepDiffers2"];

function formatDate(value: string | null | undefined, locale?: string) {
  const parsed = value ? new Date(value) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" });
}

export default function VerificationResultCard({ data, onOpenQrModal, lookedUp = false }: VerificationResultCardProps) {
  const { t, lang } = useLanguage();
  // Statuses keep their English source in STATUS_CONFIG; the shown text comes from the dictionaries.
  const statusText = (status: string, field: "label" | "title" | "description", english: string) => {
    const key = `status.${status}.${field}`;
    return isMessageKey(key) ? t(key) : english;
  };
  const [copied, setCopied] = useState(false);
  const [showTechDetails, setShowTechDetails] = useState(false);

  const fileDiffers = data.status === "TAMPERED" && data.file_differs === true;
  const printCopy = data.status === "PRINT_COPY";
  const isVerified = data.status === "VERIFIED";
  const baseConfig = STATUS_CONFIG[data.status] || STATUS_CONFIG["NOT_FOUND"];
  const statusKey = STATUS_CONFIG[data.status] ? data.status : "NOT_FOUND";
  const translated = {
    ...baseConfig,
    label: statusText(statusKey, "label", baseConfig.label),
    title: statusText(statusKey, "title", baseConfig.title),
    description: statusText(statusKey, "description", baseConfig.description),
  };
  const config = fileDiffers
    ? { ...translated, title: t("card.fileDiffersTitle"), description: t("card.fileDiffersDescription") }
    : isVerified && lookedUp
      ? { ...translated, title: t("card.lookedUpTitle"), description: t("card.lookedUpDescription") }
      : translated;
  const StatusIcon = config.icon;
  const tone = TONE_STYLES[config.tone];

  const permalink =
    typeof window !== "undefined"
      ? `${window.location.origin}/verify/${encodeURIComponent(data.public_document_id)}`
      : `/verify/${data.public_document_id}`;

  const copyPermalink = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(permalink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const registeredOn = formatDate(data.created_at, lang === "fr" ? "fr-FR" : lang === "rw" ? "rw-RW" : undefined);
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const shareResult = () => {
    navigator.share({ title: t("card.shareTitle"), url: permalink }).catch(() => {});
  };

  const officialPdfUrl = data.stamped_pdf_url
    ? `${resolveApiBase()}/verification/${encodeURIComponent(data.public_document_id)}/pdf`
    : null;

  // One honest sentence about what was actually compared, in place of a score.
  const howWeKnow =
    isVerified && data.signature_verified === true
      ? lookedUp
        ? data.has_pdf === true
          ? t("card.howSignaturePdfLookedUp")
          : t("card.howSignatureLookedUp")
        : data.has_pdf === true
          ? t("card.howSignaturePdf")
          : t("card.howSignature")
      : null;

  // The issuer's own words are worth showing for a withdrawal; the system's stock sentence is not.
  const issuerReason =
    data.status === "REVOKED" && data.reason && !/^This document/.test(data.reason) ? data.reason : null;
  const archiveNote = data.status === "ISSUER_ARCHIVED" && data.archive_reason ? data.archive_reason : null;
  const steps = fileDiffers ? FILE_DIFFERS_STEPS : NEXT_STEPS[data.status];
  // Where to go next: the corrected document, or a check of the named document by its number.
  const nextCheck =
    data.status === "REPLACED" && data.replaced_by
      ? { id: data.replaced_by, label: t("card.checkNew") }
      : fileDiffers && data.public_document_id
        ? { id: data.public_document_id, label: t("card.checkByNumber") }
        : null;

  const actionClass = "btn btn-outline px-3 py-2 text-xs";
  const labelClass = "text-sm text-slate-500";

  return (
    <article
      id="verification-result-card"
      aria-labelledby="verification-result-title"
      className="overflow-hidden rounded-lg border border-slate-200 bg-white"
    >
      <header className={`flex flex-col gap-4 bg-gradient-to-b ${tone.tint} to-white px-5 pb-6 pt-6 sm:flex-row sm:items-start sm:gap-5 sm:px-6`}>
        <span
          className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-white shadow-md ring-8 ${tone.seal} ${tone.ring}`}
          aria-hidden="true"
        >
          <StatusIcon className="h-8 w-8" />
        </span>
        <div className="min-w-0">
          <span className={`inline-block rounded-full px-3 py-1 text-sm font-semibold ${tone.pill}`}>{config.label}</span>
          <h1 id="verification-result-title" className="mt-2 text-2xl font-semibold leading-snug text-slate-900 sm:text-3xl">
            {config.title}
          </h1>
          <p className="mt-2 max-w-prose text-base leading-relaxed text-slate-700">{config.description}</p>
          {issuerReason && (
            <p className="mt-3 max-w-prose text-base leading-relaxed text-slate-700">
              <span className="font-semibold text-slate-900">{t("card.institutionSays")}</span>
              {issuerReason}
            </p>
          )}
          {archiveNote && (
            <p className="mt-3 max-w-prose text-base leading-relaxed text-slate-700">
              <span className="font-semibold text-slate-900">{t("card.archiveNote")}</span>
              {archiveNote}
            </p>
          )}
        </div>
      </header>

      {/* The record, set out like the line items on a receipt */}
      <dl className="mx-5 divide-y divide-slate-100 border-y border-slate-100 sm:mx-6">
        {!printCopy && (
          <div className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr] sm:gap-4">
            <dt className={labelClass}>{t("card.documentNumber")}</dt>
            <dd className="break-all font-mono text-sm font-semibold text-slate-900">{data.public_document_id}</dd>
          </div>
        )}
        {data.institution_name && (
          <div className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr] sm:gap-4">
            <dt className={labelClass}>{t("card.issuedBy")}</dt>
            <dd className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-900">
              {data.institution_logo_url && (
                <InstitutionLogo
                  logoUrl={data.institution_logo_url}
                  name={data.institution_name}
                  code={data.institution_code}
                  variant="card"
                  size="sm"
                />
              )}
              <span className="min-w-0 break-words">{data.institution_name}</span>
              {data.institution_website && (
                <a
                  href={data.institution_website}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 text-brand-700 hover:text-brand-900"
                  title={t("card.visitWebsite")}
                  aria-label={t("card.visitWebsite")}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </dd>
          </div>
        )}
        {registeredOn && (
          <div className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr] sm:gap-4">
            <dt className={labelClass}>{t("card.registeredOn")}</dt>
            <dd className="text-sm text-slate-900">{registeredOn}</dd>
          </div>
        )}
      </dl>

      {howWeKnow && (
        <section className="px-5 pt-4 sm:px-6" aria-labelledby="how-we-know">
          <h2 id="how-we-know" className="text-sm font-semibold text-slate-900">
            {t("card.howWeKnow")}
          </h2>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-slate-700">{howWeKnow}</p>
        </section>
      )}

      {steps && (
        <section className="px-5 pt-4 sm:px-6" aria-labelledby="next-steps">
          <h2 id="next-steps" className="text-sm font-semibold text-slate-900">
            {t("card.whatYouCanDo")}
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
            {steps.map((step) => (
              <li key={step}>{t(step)}</li>
            ))}
          </ul>
        </section>
      )}

      {printCopy && (
        <section className="px-5 pt-4 sm:px-6 print:hidden" aria-labelledby="print-copy-documents">
          <h2 id="print-copy-documents" className="text-sm font-semibold text-slate-900">
            {t("card.printCopyDocuments")}
          </h2>
          {data.document_ids && data.document_ids.length > 0 ? (
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {data.document_ids.map((id) => (
                <li key={id}>
                  <Link
                    href={verifyHref(id, "id")}
                    className="flex min-h-[48px] items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-slate-50"
                  >
                    <span className="min-w-0 break-all font-mono font-semibold text-slate-900">{id}</span>
                    <span className="flex shrink-0 items-center gap-1 text-brand-700">
                      {t("card.checkThisOne")}
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-slate-700">{t("card.printCopyNone")}</p>
          )}
        </section>
      )}

      {nextCheck && (
        <section className="px-5 pt-4 sm:px-6 print:hidden" aria-labelledby="next-check">
          <h2 id="next-check" className="sr-only">
            {nextCheck.label}
          </h2>
          <Link href={verifyHref(nextCheck.id, "id")} className="btn btn-primary w-full justify-center gap-2 sm:w-auto">
            <span>{nextCheck.label}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <p className="mt-2 break-all font-mono text-xs text-slate-500">{nextCheck.id}</p>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2 px-5 py-5 sm:px-6 print:hidden">
        {officialPdfUrl && (
          <a href={officialPdfUrl} target="_blank" rel="noreferrer" className="btn btn-primary px-3 py-2 text-xs">
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            {t("card.officialPdf")}
          </a>
        )}
        <button type="button" onClick={copyPermalink} className={actionClass} title={t("card.copyLinkTitle")}>
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span className="text-emerald-700" role="status">
                {t("card.linkCopied")}
              </span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span>{t("card.copyLink")}</span>
            </>
          )}
        </button>
        {canNativeShare && isVerified && (
          <button type="button" onClick={shareResult} className={actionClass} title={t("card.shareTitleButton")}>
            <Share2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>{t("card.share")}</span>
          </button>
        )}
        {onOpenQrModal && isVerified && (
          <button type="button" onClick={onOpenQrModal} className={actionClass} title={t("card.showQrTitle")}>
            <QrCode className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>{t("card.showQr")}</span>
          </button>
        )}
        {isVerified && typeof window !== "undefined" && (
          <button type="button" onClick={() => window.print()} className={actionClass} title={t("card.printTitle")}>
            <Printer className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>{t("card.print")}</span>
          </button>
        )}
      </div>

      {data.file_sha256 && (
        <div className="border-t border-slate-100 px-5 py-3 sm:px-6 print:hidden">
          <button
            type="button"
            onClick={() => setShowTechDetails(!showTechDetails)}
            aria-expanded={showTechDetails}
            className="flex items-center gap-1.5 text-sm text-slate-500 transition-colors hover:text-slate-800"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-150 ${showTechDetails ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
            <span>{t("card.fingerprint")}</span>
          </button>
          {showTechDetails && (
            <div className="mt-2 rounded-md bg-slate-50 p-3 text-xs text-slate-700">
              <p className="select-all break-all font-mono">{data.file_sha256}</p>
              <p className="mt-2 text-slate-500">
                {t("card.fingerprintHelp")}
              </p>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
