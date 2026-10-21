"use client";

import React, { useState } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  FileQuestion,
  Ban,
  CalendarClock,
  Scale,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  QrCode,
  FileText,
  Printer,
  ExternalLink,
  ChevronDown,
  Info,
  Share2,
} from "lucide-react";
import InstitutionLogo from "@/components/InstitutionLogo";
import { resolveApiBase } from "@/lib/api";
import type { VerifyData } from "@/lib/services/verification";

type VerificationResultCardProps = {
  data: VerifyData;
  onOpenQrModal?: () => void;
};

export const STATUS_CONFIG: Record<
  string,
  {
    tone: "success" | "danger" | "warning" | "neutral" | "info";
    borderClass: string;
    bgClass: string;
    textClass: string;
    badgeBg: string;
    badgeText: string;
    label: string;
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  VERIFIED: {
    tone: "success",
    borderClass: "border-t-emerald-600",
    bgClass: "bg-emerald-50",
    textClass: "text-emerald-950",
    badgeBg: "bg-emerald-600",
    badgeText: "text-white",
    label: "VERIFIED & AUTHENTIC",
    title: "Official & Tamper-Evident Credential",
    description:
      "This document is officially registered on DDVS. The cryptographic signature and PDF hash match the authentic issuer records.",
    icon: ShieldCheck,
  },
  NOT_FOUND: {
    tone: "neutral",
    borderClass: "border-t-slate-500",
    bgClass: "bg-slate-50",
    textClass: "text-slate-900",
    badgeBg: "bg-slate-700",
    badgeText: "text-white",
    label: "RECORD NOT FOUND",
    title: "Document Not Found in Registry",
    description:
      "No active credential matches this identifier in the DDVS registry. Please confirm the document ID or upload the official stamped PDF.",
    icon: FileQuestion,
  },
  TAMPERED: {
    tone: "danger",
    borderClass: "border-t-rose-700",
    bgClass: "bg-rose-50",
    textClass: "text-rose-950",
    badgeBg: "bg-rose-700",
    badgeText: "text-white",
    label: "TAMPER DETECTED",
    title: "CRITICAL: Integrity Check Failed",
    description:
      "This document fails cryptographic validation. Content, grades, or layout have been modified since official issuance. DO NOT ACCEPT.",
    icon: ShieldAlert,
  },
  REVOKED: {
    tone: "danger",
    borderClass: "border-t-rose-700",
    bgClass: "bg-rose-50",
    textClass: "text-rose-950",
    badgeBg: "bg-rose-700",
    badgeText: "text-white",
    label: "REVOKED",
    title: "Document Officially Revoked",
    description:
      "This document has been formally revoked by the issuing authority and is no longer legally recognized or valid.",
    icon: Ban,
  },
  EXPIRED: {
    tone: "warning",
    borderClass: "border-t-amber-600",
    bgClass: "bg-amber-50",
    textClass: "text-amber-950",
    badgeBg: "bg-amber-600",
    badgeText: "text-white",
    label: "EXPIRED",
    title: "Document Validity Expired",
    description:
      "The validity period for this certificate or credential has elapsed. A renewal or reissue is required.",
    icon: CalendarClock,
  },
  DISPUTED: {
    tone: "info",
    borderClass: "border-t-indigo-700",
    bgClass: "bg-indigo-50",
    textClass: "text-indigo-950",
    badgeBg: "bg-indigo-700",
    badgeText: "text-white",
    label: "UNDER DISPUTE",
    title: "Administrative Review in Progress",
    description:
      "This credential is under investigation by the issuing institution. Verification is provisionally paused.",
    icon: Scale,
  },
  ISSUER_ARCHIVED: {
    tone: "warning",
    borderClass: "border-t-amber-600",
    bgClass: "bg-amber-50",
    textClass: "text-amber-950",
    badgeBg: "bg-amber-600",
    badgeText: "text-white",
    label: "ISSUER ARCHIVED",
    title: "Authentic as issued",
    description:
      "Authentic as issued. The issuer is archived and no longer on the platform, so this credential can't be confirmed as current.",
    icon: AlertTriangle,
  },
  KEY_REVOKED: {
    tone: "danger",
    borderClass: "border-t-rose-700",
    bgClass: "bg-rose-50",
    textClass: "text-rose-950",
    badgeBg: "bg-rose-700",
    badgeText: "text-white",
    label: "SIGNING KEY REVOKED",
    title: "Issuer signing key revoked",
    description:
      "The issuer's signing key has been revoked. This credential cannot be confirmed.",
    icon: ShieldAlert,
  },
  ISSUER_SUSPENDED: {
    tone: "danger",
    borderClass: "border-t-rose-700",
    bgClass: "bg-rose-50",
    textClass: "text-rose-950",
    badgeBg: "bg-rose-600",
    badgeText: "text-white",
    label: "ISSUER SUSPENDED",
    title: "Issuing Institution Suspended",
    description:
      "The institution that issued this document is currently suspended from DDVS. You should not rely on this credential until reinstated.",
    icon: AlertTriangle,
  },
  RATE_LIMITED: {
    tone: "warning",
    borderClass: "border-t-amber-600",
    bgClass: "bg-amber-50",
    textClass: "text-amber-950",
    badgeBg: "bg-amber-600",
    badgeText: "text-white",
    label: "RATE LIMITED",
    title: "Verification Rate Limit Reached",
    description: "Too many verification requests received recently. Please wait a moment before trying again.",
    icon: ClockIcon,
  },
  STORAGE_UNAVAILABLE: {
    tone: "warning",
    borderClass: "border-t-amber-600",
    bgClass: "bg-amber-50",
    textClass: "text-amber-950",
    badgeBg: "bg-amber-600",
    badgeText: "text-white",
    label: "STORAGE TEMPORARY ISSUE",
    title: "Storage Temporarily Unavailable",
    description: "The registry could not read the stored artifact right now. This is a temporary network issue, not a tamper failure.",
    icon: AlertTriangle,
  },
};

function ClockIcon({ className }: { className?: string }) {
  return <CalendarClock className={className} />;
}

export default function VerificationResultCard({
  data,
  onOpenQrModal,
}: VerificationResultCardProps) {
  const [copied, setCopied] = useState(false);
  const [showTechDetails, setShowTechDetails] = useState(false);

  const config = STATUS_CONFIG[data.status] || STATUS_CONFIG["NOT_FOUND"];
  const StatusIcon = config.icon;
  const isVerified = data.status === "VERIFIED";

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

  const registeredOn = data.created_at ? new Date(data.created_at) : null;
  // Only real checks: the issuer and date are already shown in the record above.
  const verifiedChecks = [
    data.signature_verified === true ? "Digital signature is valid" : null,
    data.has_pdf === true ? "Official PDF matches the registered copy" : null,
  ].filter((check): check is string => Boolean(check));
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const shareResult = () => {
    navigator.share({ title: "DDVS verification result", url: permalink }).catch(() => {});
  };

  const officialPdfUrl = data.stamped_pdf_url
    ? `${resolveApiBase()}/verification/${encodeURIComponent(data.public_document_id)}/pdf`
    : null;

  const toneIcon =
    isVerified
      ? "text-emerald-700"
      : config.tone === "danger"
        ? "text-rose-700"
        : config.tone === "warning"
          ? "text-amber-700"
          : config.tone === "info"
            ? "text-indigo-700"
            : "text-slate-600";

  const actionClass = "btn btn-outline px-3 py-2 text-xs";

  return (
    <article
      id="verification-result-card"
      aria-labelledby="verification-result-title"
      className={`overflow-hidden rounded-lg border border-t-4 border-slate-200 bg-white ${config.borderClass}`}
    >
      {/* Outcome: the one thing a verifier needs first */}
      <header className={`px-5 py-5 sm:px-6 ${config.bgClass}`}>
        <div className="flex items-start gap-3">
          <StatusIcon className={`mt-0.5 h-6 w-6 shrink-0 ${toneIcon}`} />
          <div className="min-w-0">
            <p className={`text-xs font-semibold uppercase tracking-[0.08em] ${config.textClass}`}>{config.label}</p>
            <h1 id="verification-result-title" className={`mt-1 text-xl font-semibold sm:text-2xl ${config.textClass}`}>
              {config.title}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-700 sm:text-base">{data.reason || config.description}</p>
            {data.status === "ISSUER_ARCHIVED" && data.archive_reason ? (
              <p className="mt-2 text-sm leading-relaxed text-amber-950">Archive note: {data.archive_reason}</p>
            ) : null}
          </div>
        </div>
      </header>

      {/* The record: what was looked up and who issued it */}
      <dl className="grid grid-cols-1 gap-x-8 gap-y-4 border-b border-slate-200 px-5 py-5 sm:grid-cols-2 sm:px-6">
        <div className="min-w-0">
          <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">Document ID</dt>
          <dd className="mt-1 break-all font-mono text-sm font-semibold text-slate-900">{data.public_document_id}</dd>
        </div>
        {data.institution_name && (
          <div className="min-w-0">
            <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">Issued by</dt>
            <dd className="mt-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
              {data.institution_logo_url && (
                <InstitutionLogo
                  logoUrl={data.institution_logo_url}
                  name={data.institution_name}
                  code={data.institution_code}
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
        {registeredOn && !Number.isNaN(registeredOn.getTime()) && (
          <div>
            <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">Registered</dt>
            <dd className="mt-1 text-sm text-slate-900">
              {registeredOn.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}
            </dd>
          </div>
        )}
      </dl>

      {/* VERIFIED: only what was actually checked for this record */}
      {isVerified && verifiedChecks.length > 0 && (
        <section className="border-b border-slate-200 px-5 py-5 sm:px-6" aria-labelledby="checks-heading">
          <h2 id="checks-heading" className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">
            What was checked
          </h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {verifiedChecks.map((check) => (
              <li key={check} className="flex items-center gap-2.5 py-2 text-sm text-slate-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>{check}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* NOT FOUND: what to try next */}
      {data.status === "NOT_FOUND" && (
        <section className="border-b border-slate-200 px-5 py-5 sm:px-6">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
            Things to check
          </h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
            <li>
              Make sure the Document ID has no spaces, for example <code className="font-mono">RTB-DIP-2026-000001</code>.
            </li>
            <li>If you hold the paper certificate, scan its QR code with your camera.</li>
            <li>
              If you uploaded a PDF, use the <strong>official stamped copy</strong> from DDVS, not a scan or preview.
            </li>
            <li>Contact the issuing institution if you believe this is a mistake.</li>
          </ul>
        </section>
      )}

      {/* TAMPERED: plain, serious warning */}
      {data.status === "TAMPERED" && (
        <section className="border-b border-rose-200 bg-rose-50 px-5 py-5 text-sm text-rose-950 sm:px-6" role="alert">
          <h2 className="flex items-center gap-1.5 font-semibold">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            This record or file was altered
          </h2>
          <p className="mt-2 leading-relaxed">
            What you are checking does not match the signature the issuer registered. This strongly suggests it was forged or
            edited after it was signed. Do not accept it.
          </p>
        </section>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2 px-5 py-4 sm:px-6 print:hidden">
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

      {/* Technical fingerprint, folded away */}
      {data.file_sha256 && (
        <div className="border-t border-slate-200 px-5 py-3 sm:px-6 print:hidden">
          <button
            type="button"
            onClick={() => setShowTechDetails(!showTechDetails)}
            aria-expanded={showTechDetails}
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-slate-800"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-150 ${showTechDetails ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
            <span>File fingerprint (SHA-256)</span>
          </button>
          {showTechDetails && (
            <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <p className="select-all break-all font-mono font-semibold">{data.file_sha256}</p>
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
