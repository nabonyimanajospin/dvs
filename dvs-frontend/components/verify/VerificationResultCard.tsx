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

type VerificationResultCardProps = {
  data: VerifyData;
  onOpenQrModal?: () => void;
  /** Set when the record was looked up by its number (typed, scanned or opened from a link), not by uploading a file. */
  lookedUp?: boolean;
};

// A scan or a typed number finds the record; it cannot read the paper someone is holding. Saying "this document is
// genuine" there invites trusting a fake paper that carries a copied QR code, so the wording is about the record.
const LOOKED_UP_VERIFIED = {
  title: "This record is genuine.",
  description:
    "It was issued by the institution named below and has not been changed since. Looking it up cannot check the paper in your hand, so compare your paper with the details on this page.",
};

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
const NEXT_STEPS: Partial<Record<string, string[]>> = {
  NOT_FOUND: [
    "Check the document number for typing mistakes and spaces. It looks like RTB-DIP-2026-000001.",
    "If you have the paper copy, scan the QR code printed on it with your phone camera.",
    "If you uploaded a PDF, use the stamped copy the institution gave out, not a photo or scan of it.",
    "Ask the institution if you still believe it should be there.",
  ],
  TAMPERED: [
    "Ask the holder for the stamped PDF straight from the institution.",
    "Contact the institution to confirm what it issued.",
  ],
};

// An uploaded file that names a real document but is not the issued file. It may be forged, or only re-saved or
// compressed by an app on the way, so the answer is "not this copy", and the document itself can still be checked.
const FILE_DIFFERS_CONFIG = {
  title: "This file is not the exact file that was issued.",
  description:
    "Its content may have been edited, or the file may only have been re-saved or compressed, for example when sent through a messaging app. Either way, this copy can't be trusted as it is.",
};
const FILE_DIFFERS_STEPS = [
  "Check the document itself by its number, with the button below.",
  "Ask the holder for the original PDF from the institution, not a forwarded copy.",
];

function formatDate(value: string | null | undefined) {
  const parsed = value ? new Date(value) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

export default function VerificationResultCard({ data, onOpenQrModal, lookedUp = false }: VerificationResultCardProps) {
  const [copied, setCopied] = useState(false);
  const [showTechDetails, setShowTechDetails] = useState(false);

  const fileDiffers = data.status === "TAMPERED" && data.file_differs === true;
  const isVerified = data.status === "VERIFIED";
  const baseConfig = STATUS_CONFIG[data.status] || STATUS_CONFIG["NOT_FOUND"];
  const config = fileDiffers
    ? { ...baseConfig, ...FILE_DIFFERS_CONFIG }
    : isVerified && lookedUp
      ? { ...baseConfig, ...LOOKED_UP_VERIFIED }
      : baseConfig;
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

  const registeredOn = formatDate(data.created_at);
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const shareResult = () => {
    navigator.share({ title: "DDVS verification result", url: permalink }).catch(() => {});
  };

  const officialPdfUrl = data.stamped_pdf_url
    ? `${resolveApiBase()}/verification/${encodeURIComponent(data.public_document_id)}/pdf`
    : null;

  // One honest sentence about what was actually compared, in place of a score.
  const howWeKnow =
    isVerified && data.signature_verified === true
      ? lookedUp
        ? data.has_pdf === true
          ? "We checked the institution's digital signature, and the official PDF stored with this record is unchanged. That is the institution's copy, not the paper you are holding."
          : "We checked the institution's digital signature on this record, and it is valid. That does not check the paper you are holding."
        : data.has_pdf === true
          ? "We checked the institution's digital signature, and the PDF is identical to the copy the institution registered."
          : "We checked the institution's digital signature on this record, and it is valid."
      : null;

  // The issuer's own words are worth showing for a withdrawal; the system's stock sentence is not.
  const issuerReason =
    data.status === "REVOKED" && data.reason && !/^This document/.test(data.reason) ? data.reason : null;
  const archiveNote = data.status === "ISSUER_ARCHIVED" && data.archive_reason ? data.archive_reason : null;
  const steps = fileDiffers ? FILE_DIFFERS_STEPS : NEXT_STEPS[data.status];
  // Where to go next: the corrected document, or a check of the named document by its number.
  const nextCheck =
    data.status === "REPLACED" && data.replaced_by
      ? { id: data.replaced_by, label: "Check the new document" }
      : fileDiffers && data.public_document_id
        ? { id: data.public_document_id, label: "Check this document by its number" }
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
              <span className="font-semibold text-slate-900">The institution says: </span>
              {issuerReason}
            </p>
          )}
          {archiveNote && (
            <p className="mt-3 max-w-prose text-base leading-relaxed text-slate-700">
              <span className="font-semibold text-slate-900">Note from the archive: </span>
              {archiveNote}
            </p>
          )}
        </div>
      </header>

      {/* The record, set out like the line items on a receipt */}
      <dl className="mx-5 divide-y divide-slate-100 border-y border-slate-100 sm:mx-6">
        <div className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr] sm:gap-4">
          <dt className={labelClass}>Document number</dt>
          <dd className="break-all font-mono text-sm font-semibold text-slate-900">{data.public_document_id}</dd>
        </div>
        {data.institution_name && (
          <div className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr] sm:gap-4">
            <dt className={labelClass}>Issued by</dt>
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
                  title="Visit the institution's website"
                  aria-label="Visit the institution's website"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </dd>
          </div>
        )}
        {registeredOn && (
          <div className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr] sm:gap-4">
            <dt className={labelClass}>Registered on</dt>
            <dd className="text-sm text-slate-900">{registeredOn}</dd>
          </div>
        )}
      </dl>

      {howWeKnow && (
        <section className="px-5 pt-4 sm:px-6" aria-labelledby="how-we-know">
          <h2 id="how-we-know" className="text-sm font-semibold text-slate-900">
            How we know
          </h2>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-slate-700">{howWeKnow}</p>
        </section>
      )}

      {steps && (
        <section className="px-5 pt-4 sm:px-6" aria-labelledby="next-steps">
          <h2 id="next-steps" className="text-sm font-semibold text-slate-900">
            What you can do
          </h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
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
            Official PDF
          </a>
        )}
        <button type="button" onClick={copyPermalink} className={actionClass} title="Copy verification link">
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span className="text-emerald-700" role="status">
                Link copied
              </span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span>Copy link</span>
            </>
          )}
        </button>
        {canNativeShare && isVerified && (
          <button type="button" onClick={shareResult} className={actionClass} title="Share this verification result">
            <Share2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>Share</span>
          </button>
        )}
        {onOpenQrModal && isVerified && (
          <button type="button" onClick={onOpenQrModal} className={actionClass} title="Show the verification QR code">
            <QrCode className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>Show QR</span>
          </button>
        )}
        {isVerified && typeof window !== "undefined" && (
          <button type="button" onClick={() => window.print()} className={actionClass} title="Print verification receipt">
            <Printer className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>Print proof</span>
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
            <span>File fingerprint (SHA-256)</span>
          </button>
          {showTechDetails && (
            <div className="mt-2 rounded-md bg-slate-50 p-3 text-xs text-slate-700">
              <p className="select-all break-all font-mono">{data.file_sha256}</p>
              <p className="mt-2 text-slate-500">
                Anyone can compute the SHA-256 of a downloaded copy and compare it with this value.
              </p>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
