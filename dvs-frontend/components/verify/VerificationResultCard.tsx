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
    borderClass: "border-emerald-300 shadow-emerald-500/10",
    bgClass: "bg-gradient-to-b from-emerald-50/90 via-white to-emerald-50/30",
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
    borderClass: "border-slate-300 shadow-slate-500/5",
    bgClass: "bg-gradient-to-b from-slate-50 via-white to-slate-50/60",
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
    borderClass: "border-rose-400 shadow-rose-500/15",
    bgClass: "bg-gradient-to-b from-rose-50 via-white to-rose-50/40",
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
    borderClass: "border-rose-300 shadow-rose-500/10",
    bgClass: "bg-gradient-to-b from-rose-50/80 via-white to-rose-50/20",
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
    borderClass: "border-amber-300 shadow-amber-500/10",
    bgClass: "bg-gradient-to-b from-amber-50/80 via-white to-amber-50/20",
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
    borderClass: "border-indigo-300 shadow-indigo-500/10",
    bgClass: "bg-gradient-to-b from-indigo-50/80 via-white to-indigo-50/20",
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
    borderClass: "border-amber-300 shadow-amber-500/10",
    bgClass: "bg-gradient-to-b from-amber-50/80 via-white to-amber-50/20",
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
    borderClass: "border-rose-300 shadow-rose-500/10",
    bgClass: "bg-gradient-to-b from-rose-50/80 via-white to-rose-50/20",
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
    borderClass: "border-rose-300 shadow-rose-500/10",
    bgClass: "bg-gradient-to-b from-rose-50/80 via-white to-rose-50/20",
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
    borderClass: "border-amber-300",
    bgClass: "bg-gradient-to-b from-amber-50 via-white to-amber-50/50",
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
    borderClass: "border-amber-300",
    bgClass: "bg-gradient-to-b from-amber-50 via-white to-amber-50/50",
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
  const verifiedChecks = [
    data.signature_verified === true ? "Digital signature is valid" : null,
    data.has_pdf === true ? "Official PDF matches the registered copy" : null,
    data.institution_name ? `Issued by ${data.institution_name}` : null,
    registeredOn && !Number.isNaN(registeredOn.getTime())
      ? `Registered on ${registeredOn.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}`
      : null,
  ].filter((check): check is string => Boolean(check));
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const shareResult = () => {
    navigator.share({ title: "DDVS verification result", url: permalink }).catch(() => {});
  };

  const officialPdfUrl = data.stamped_pdf_url
    ? `${resolveApiBase()}/verification/${encodeURIComponent(data.public_document_id)}/pdf`
    : null;

  return (
    <div
      id="verification-result-card"
      className={`rounded-2xl border-2 transition-all duration-300 ${config.borderClass} ${config.bgClass} p-5 sm:p-7 shadow-lg relative overflow-hidden`}
    >
      {/* Subtle watermark aura */}
      <div className="absolute -top-16 -right-16 w-48 h-48 rounded-full bg-slate-200/20 blur-3xl pointer-events-none" />

      {/* Top Banner Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-black/5">
        <div className="flex items-center gap-3 min-w-0">
          {data.institution_logo_url && (
            <div className="shrink-0 p-1 bg-white rounded-xl shadow-sm border border-slate-100">
              <InstitutionLogo
                logoUrl={data.institution_logo_url}
                name={data.institution_name ?? "Institution"}
                code={data.institution_code}
                size="md"
              />
            </div>
          )}
          <div className="min-w-0">
            {data.institution_name && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {data.institution_name}
                </span>
                {data.institution_website && (
                  <a
                    href={data.institution_website}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center text-xs text-brand-600 hover:text-brand-800 hover:underline"
                    title="Visit official institution website"
                  >
                    <ExternalLink className="w-3 h-3 ml-0.5 inline" />
                  </a>
                )}
              </div>
            )}
            <div className="flex items-center gap-2 mt-0.5">
              <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                {data.public_document_id}
              </span>
            </div>
          </div>
        </div>

        {/* Status Pill Badge */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-black uppercase tracking-wider shadow-sm ${config.badgeBg} ${config.badgeText}`}
          >
            <StatusIcon className="w-3.5 h-3.5" />
            {config.label}
          </span>
        </div>
      </div>

      {/* Main Title & Headline */}
      <div className="mt-5 space-y-2">
        <div className="flex items-start gap-3">
          <div
            className={`p-2.5 rounded-xl shrink-0 ${
              isVerified
                ? "bg-emerald-100/90 text-emerald-700"
                : config.tone === "danger"
                ? "bg-rose-100 text-rose-700"
                : config.tone === "warning"
                ? "bg-amber-100 text-amber-700"
                : "bg-slate-100 text-slate-700"
            }`}
          >
            <StatusIcon className="w-6 h-6" />
          </div>
          <div>
            <h1 className={`text-xl sm:text-2xl font-black tracking-tight ${config.textClass}`}>
              {config.title}
            </h1>
            <p className="mt-1.5 text-sm sm:text-base text-slate-700 leading-relaxed font-normal">
              {data.reason || config.description}
            </p>
            {data.status === "ISSUER_ARCHIVED" && data.archive_reason ? (
              <p className="mt-2 text-xs sm:text-sm text-amber-950 leading-relaxed">
                Archive note: {data.archive_reason}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {/* VERIFIED SPECIFIC: only what was actually checked for this record */}
      {isVerified && verifiedChecks.length > 0 && (
        <div className="mt-5 pt-4 border-t border-emerald-100/80">
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" aria-label="What was checked">
            {verifiedChecks.map((check) => (
              <li
                key={check}
                className="flex items-center gap-2 text-sm font-medium text-emerald-900 bg-emerald-50/80 px-3 py-2.5 rounded-lg border border-emerald-200/50"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                <span>{check}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* NOT FOUND SPECIFIC: Guided Help & Next Actions */}
      {data.status === "NOT_FOUND" && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs space-y-2 text-slate-700">
          <p className="font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-slate-600" />
            Troubleshooting Tips for Verifiers:
          </p>
          <ul className="list-disc pl-5 space-y-1 text-slate-600 leading-normal">
            <li>Ensure the Document ID has no spaces (e.g. <code>RTB-DIP-2026-000001</code>).</li>
            <li>If you have the physical paper certificate, scan the embedded QR code directly with your camera.</li>
            <li>If you uploaded a PDF, confirm you uploaded the <strong>official stamped copy</strong> from DDVS, not a scanned preview.</li>
            <li>Contact the issuing institution if you believe this is an error.</li>
          </ul>
        </div>
      )}

      {/* TAMPERED SPECIFIC: High-Impact Warning Box */}
      {data.status === "TAMPERED" && (
        <div className="mt-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 space-y-2">
          <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-rose-800">
            <ShieldAlert className="w-4 h-4 text-rose-600" />
            Security Alert: Altered Artifact
          </div>
          <p className="leading-relaxed">
            The record or file being checked does not match the tamper-proof signature the issuer registered in DDVS. This strongly indicates that the document was forged, edited, or altered after it was signed.
          </p>
        </div>
      )}

      {/* Actions Toolbar */}
      <div className="mt-6 pt-4 border-t border-black/5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Share / Copy Link button */}
          <button
            type="button"
            onClick={copyPermalink}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 hover:text-slate-900 active:scale-95"
            title="Copy verification link"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700">Link Copied!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-500" />
                <span>Copy Link</span>
              </>
            )}
          </button>

          {canNativeShare && isVerified && (
            <button
              type="button"
              onClick={shareResult}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 hover:text-slate-900 active:scale-95"
              title="Share this verification result"
            >
              <Share2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Share</span>
            </button>
          )}

          {/* Show QR Modal button */}
          {onOpenQrModal && isVerified && (
            <button
              type="button"
              onClick={onOpenQrModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 hover:text-slate-900 active:scale-95"
              title="Show mobile verification QR code"
            >
              <QrCode className="w-3.5 h-3.5 text-slate-500" />
              <span>Show QR</span>
            </button>
          )}

          {/* Print button */}
          {isVerified && typeof window !== "undefined" && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 hover:text-slate-900 active:scale-95"
              title="Print verification receipt"
              aria-label="Print verification receipt"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print Proof</span>
            </button>
          )}

          {/* Download Official PDF */}
          {officialPdfUrl && (
            <a
              href={officialPdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-95"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Official PDF</span>
            </a>
          )}
        </div>

      </div>

      {/* Technical Audit Hash Accordion */}
      {data.file_sha256 && (
        <div className="mt-4 pt-3 border-t border-black/5">
          <button
            type="button"
            onClick={() => setShowTechDetails(!showTechDetails)}
            className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 hover:text-slate-600 transition-colors"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                showTechDetails ? "rotate-180" : ""
              }`}
            />
            <span>Cryptographic Audit Fingerprint (SHA-256)</span>
          </button>
          {showTechDetails && (
            <div className="mt-2 p-3 rounded-lg bg-slate-100/80 border border-slate-200 text-xs font-mono space-y-1 text-slate-700 break-all animate-fade-in">
              <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider font-sans">
                Authoritative Document SHA-256 Digest
              </div>
              <div className="select-all font-semibold">{data.file_sha256}</div>
              <div className="text-[10px] text-slate-500 font-sans mt-1">
                Auditors can independently verify this hash against any downloaded PDF copy.
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
