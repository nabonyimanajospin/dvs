"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import InstitutionLogo from "@/components/InstitutionLogo";
import { resolveApiBase } from "@/lib/api";
import { rememberVerification } from "@/lib/recent-verifications";
import { requestDocumentOtp, verifyDocument, verifyDocumentOtp, type VerifyData } from "@/lib/services/verification";
import { errorToUserMessage, toUserFacingError } from "@/lib/user-facing-errors";

const STATUS_CONFIG: Record<string, { color: string; bg: string; border: string; label: string; icon: string; title: string; subtitle: string }> = {
  VERIFIED:  { color: "text-green-800",  bg: "bg-green-50",  border: "border-green-300",  label: "✓ VERIFIED", icon: "✓", title: "Document is Valid & Authentic", subtitle: "This document has been cryptographically verified and is officially recognized by the issuing institution." },
  NOT_FOUND: { color: "text-slate-700",  bg: "bg-slate-50",  border: "border-slate-200",  label: "NOT FOUND", icon: "•", title: "Record Not Found", subtitle: "This document ID does not exist in the registry." },
  REVOKED:   { color: "text-red-800",    bg: "bg-red-50",    border: "border-red-300",    label: "REVOKED", icon: "✕", title: "Document Revoked", subtitle: "This document has been officially revoked by the issuing institution and is no longer valid." },
  EXPIRED:   { color: "text-amber-800",  bg: "bg-amber-50",  border: "border-amber-300",  label: "EXPIRED", icon: "—", title: "Document Expired", subtitle: "This document's validity period has expired." },
  DISPUTED:  { color: "text-orange-800", bg: "bg-orange-50", border: "border-orange-300", label: "DISPUTED", icon: "!", title: "Under Dispute", subtitle: "This document is currently under investigation by the issuing institution." },
  TAMPERED:  { color: "text-red-900",    bg: "bg-red-100",   border: "border-red-500",    label: "TAMPERED", icon: "!", title: "WARNING: TAMPERED RECORD", subtitle: "This document fails cryptographic integrity checks. It has been altered or forged. DO NOT TRUST." },
  RATE_LIMITED: { color: "text-amber-800", bg: "bg-amber-50", border: "border-amber-300", label: "RATE LIMITED", icon: "!", title: "Too Many Requests", subtitle: "Please wait a moment before verifying this document again." },
  STORAGE_UNAVAILABLE: { color: "text-amber-800", bg: "bg-amber-50", border: "border-amber-300", label: "TEMPORARY ISSUE", icon: "!", title: "Storage Temporarily Unavailable", subtitle: "The registry could not read the stored file right now. Try again shortly — this is not a tamper result." },
  ISSUER_SUSPENDED: { color: "text-red-800", bg: "bg-red-50", border: "border-red-300", label: "ISSUER SUSPENDED", icon: "✕", title: "Issuing Institution Suspended", subtitle: "The issuer is currently suspended. Do not rely on this credential until the institution is reinstated." },
};

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  DEG: "Bachelor Degree",
  TRN: "Training Certificate",
  CRS: "Course Certificate",
  LIC: "License",
  CRT: "Certificate",
};

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <tr className="border-b border-slate-100 last:border-b-0">
      <td className="py-2 pr-4 text-sm font-medium text-slate-500 w-36 sm:w-44 align-top shrink-0">{label}</td>
      <td className="py-2 text-sm text-slate-800 break-words min-w-0">{value}</td>
    </tr>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">{children}</p>
  );
}

function ConfidenceIndicators({ data }: { data: VerifyData }) {
  if (data.status !== "VERIFIED") return null;
  const items = [
    { label: "Institution verified by DDVS", ok: true },
    { label: "Digital signature valid", ok: data.signature_verified === true },
    { label: "Document active", ok: data.status === "VERIFIED" },
    { label: "Official PDF available", ok: data.has_pdf === true },
    { label: "Academic records on file", ok: data.has_academic_records === true },
  ];
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Verification Confidence</p>
      <div className="space-y-1">
        {items.map((item) => (
          <div key={item.label} className="flex items-center gap-2 text-sm">
            <span className={item.ok ? "text-green-600" : "text-slate-400"}>
              {item.ok ? "✓" : "–"}
            </span>
            <span className={item.ok ? "text-slate-700" : "text-slate-400"}>{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function HashTamperSeal({ hash }: { hash?: string | null }) {
  if (!hash) return null;
  const preview = hash.length > 16 ? `${hash.slice(0, 8)}...${hash.slice(-8)}` : hash;
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">PDF Tamper Seal</p>
      <p className="mt-1 text-sm text-emerald-900">
        The official PDF hash is registered with DDVS and checked during verification.
      </p>
      <p className="mt-2 break-all font-mono text-xs font-semibold text-emerald-800">{preview}</p>
    </div>
  );
}

function MetaRow({ label, value }: { label: string; value: unknown }) {
  if (value === null || value === undefined || value === "") return null;
  return <Row label={label} value={String(value)} />;
}

function EvidenceSections({ data }: { data: VerifyData }) {
  const meta = (data.document_metadata ?? {}) as Record<string, unknown>;
  const holderLabel = data.holder_label || "Holder";
  const et = data.evidence_type;

  if (et === "full_transcript") {
    const hasStudent = Boolean(data.student_number);
    const hasAcademicRecords = (data.academic_records?.length ?? 0) > 0;
    return (
      <>
        {hasStudent && (
          <div>
            <SectionLabel>{holderLabel} Information</SectionLabel>
            <table className="w-full">
              <tbody>
                <Row label="Full Name" value={<span className="font-semibold">{data.holder_name}</span>} />
                <Row label={`${holderLabel} Number`} value={<span className="font-mono">{data.student_number}</span>} />
                <Row label="Program" value={data.student_program} />
                <Row label="Department" value={data.student_department} />
                <Row label="Level" value={data.student_level} />
                <Row label="Enrolled" value={data.enrollment_year} />
                <Row label="Graduated" value={data.graduation_year} />
              </tbody>
            </table>
          </div>
        )}
        <div>
          <SectionLabel>Document Details</SectionLabel>
          <table className="w-full">
            <tbody>
              {!hasStudent && <Row label="Holder Name" value={<span className="font-semibold">{data.holder_name}</span>} />}
              <Row label="Document Type" value={DOCUMENT_TYPE_LABELS[data.document_type ?? ""] ?? data.document_type} />
              {!hasStudent && <Row label="Department" value={data.department} />}
              <Row label="Grade / Class" value={data.grade_class} />
              <Row label="Issue Year" value={data.issue_year} />
            </tbody>
          </table>
        </div>
        {hasAcademicRecords && (
          <div>
            <SectionLabel>Academic Records</SectionLabel>
            <div className="-mx-2 overflow-x-auto sm:mx-0">
            <div className="inline-block min-w-full align-middle">
            <div className="overflow-hidden rounded-lg border border-slate-200">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Course</th>
                    <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Code</th>
                    <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Year</th>
                    <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Semester</th>
                    <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Grade</th>
                    <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Score</th>
                  </tr>
                </thead>
                <tbody>
                  {data.academic_records!.map((r, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      <td className="px-4 py-2 font-medium text-slate-800">{r.course_name}</td>
                      <td className="px-4 py-2 font-mono text-xs text-slate-500">{r.course_code ?? "—"}</td>
                      <td className="px-4 py-2 text-slate-600 whitespace-nowrap">{r.academic_year ?? "—"}</td>
                      <td className="px-4 py-2 text-slate-600 whitespace-nowrap">{r.semester ?? "—"}</td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        {r.grade ? (
                          <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-800">
                            {r.grade}
                          </span>
                        ) : "—"}
                      </td>
                      <td className="px-4 py-2 text-slate-600">{r.score ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </div>
            </div>
          </div>
        )}
      </>
    );
  }

  if (et === "training_record") {
    return (
      <div>
        <SectionLabel>{holderLabel} & Training Details</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            {data.student_number && <Row label={`${holderLabel} ID`} value={<span className="font-mono">{data.student_number}</span>} />}
            <Row label="Document Type" value={DOCUMENT_TYPE_LABELS[data.document_type ?? ""] ?? data.document_type} />
            <Row label="Issue Year" value={data.issue_year} />
            <MetaRow label="Duration" value={meta.duration} />
            <MetaRow label="Sessions" value={meta.sessions} />
            <MetaRow label="Certified by" value={meta.assessor_name} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "completion") {
    return (
      <div>
        <SectionLabel>{holderLabel} & Completion Details</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            {data.student_number && <Row label={`${holderLabel} ID`} value={<span className="font-mono">{data.student_number}</span>} />}
            <Row label="Document Type" value={DOCUMENT_TYPE_LABELS[data.document_type ?? ""] ?? data.document_type} />
            <Row label="Issue Year" value={data.issue_year} />
            <MetaRow label="Duration" value={meta.duration} />
            <MetaRow label="Certified by" value={meta.assessor_name} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "attendance") {
    return (
      <div>
        <SectionLabel>Attendance Details</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            <MetaRow label="Event" value={meta.event_name} />
            <MetaRow label="Event Date" value={meta.event_date} />
            <MetaRow label="Attendance Duration" value={meta.attendance_duration} />
            <MetaRow label="Confirmation Method" value={meta.confirmation_method} />
            <MetaRow label="Reference Number" value={meta.reference_number} />
            <Row label="Document Type" value={DOCUMENT_TYPE_LABELS[data.document_type ?? ""] ?? data.document_type} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "membership") {
    const ms = data.membership_status;
    return (
      <div>
        <SectionLabel>Membership Details</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            {data.student_number && <Row label={`${holderLabel} ID`} value={<span className="font-mono">{data.student_number}</span>} />}
            <MetaRow label="Membership Type" value={meta.membership_type} />
            <MetaRow label="Valid From" value={meta.valid_from} />
            <MetaRow label="Valid Until" value={meta.valid_until} />
            {ms && (
              <Row
                label="Membership Status"
                value={
                  <span className={ms === "ACTIVE" ? "font-semibold text-green-700" : "font-semibold text-red-700"}>
                    {ms === "ACTIVE" ? "✓ ACTIVE" : "✗ EXPIRED"}
                  </span>
                }
              />
            )}
            <Row label="Document Type" value={DOCUMENT_TYPE_LABELS[data.document_type ?? ""] ?? data.document_type} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "clearance") {
    const cs = data.clearance_status;
    return (
      <div>
        <SectionLabel>Clearance Details</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            <MetaRow label="Clearance Type" value={meta.clearance_type} />
            <MetaRow label="Issue Date" value={meta.issue_date} />
            <MetaRow label="Valid Until" value={meta.valid_until} />
            {cs && (
              <Row
                label="Status"
                value={
                  <span className={cs === "VALID" ? "font-semibold text-green-700" : "font-semibold text-red-700"}>
                    {cs === "VALID" ? "✓ VALID" : "✗ EXPIRED"}
                  </span>
                }
              />
            )}
            <Row label="Document Type" value={DOCUMENT_TYPE_LABELS[data.document_type ?? ""] ?? data.document_type} />
            <Row label="Issue Year" value={data.issue_year} />
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div>
      <SectionLabel>Document Details</SectionLabel>
      <table className="w-full">
        <tbody>
          <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
          <Row label="Document Type" value={DOCUMENT_TYPE_LABELS[data.document_type ?? ""] ?? data.document_type} />
          <Row label="Department" value={data.department} />
          <Row label="Grade / Class" value={data.grade_class} />
          <Row label="Issue Year" value={data.issue_year} />
        </tbody>
      </table>
    </div>
  );
}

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

  useEffect(() => {
    if (!documentId) return;

    let cancelled = false;
    setError(null);
    setData(null);
    setOtpRequested(false);
    setOtpInput("");
    setOtpChallengeId(null);
    setPinInput("");
    setUnlockError(null);

    // Always ask the registry — never trust ?status= from the URL.
    verifyDocument(documentId)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        rememberVerification(result.public_document_id || documentId);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorToUserMessage(err, "verify"));
      });

    return () => {
      cancelled = true;
    };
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
      <div className="container-page">
        <div className="card mx-auto max-w-2xl space-y-4 text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
          <div>
            <p className="text-base font-semibold text-slate-700">Checking document…</p>
            <p className="mt-1 text-sm text-slate-500">Matching the ID against the DDVS registry. This may take a few seconds on mobile.</p>
          </div>
        </div>
      </div>
    );
  }

  const c = STATUS_CONFIG[data.status] ?? STATUS_CONFIG["NOT_FOUND"];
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

        {/* Compact Verification Result Header */}
        {data.status === "VERIFIED" ? (
          <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/90 via-white to-emerald-50/40 p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {(data.institution_name || data.institution_logo_url) && (
                  <div className="shrink-0">
                    <InstitutionLogo
                      logoUrl={data.institution_logo_url}
                      name={data.institution_name ?? "Institution"}
                      code={data.institution_code}
                      size="sm"
                    />
                  </div>
                )}
                <div className="min-w-0">
                  {data.institution_name && (
                    <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider truncate">
                      {data.institution_website ? (
                        <a href={data.institution_website} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">
                          {data.institution_name}
                        </a>
                      ) : (
                        data.institution_name
                      )}
                    </p>
                  )}
                  <h1 className="text-lg sm:text-xl font-extrabold text-emerald-950 flex items-center gap-1.5 mt-0.5">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] text-white">✓</span>
                    Valid & Authentic Credential
                  </h1>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-white shrink-0 shadow-sm">
                Verified
              </span>
            </div>

            <p className="text-xs sm:text-sm text-emerald-800/90 leading-relaxed">
              This document is officially registered on DDVS and matches the authentic issuer record.
            </p>

            {data.signature_verified && (
              <div className="flex items-center gap-1.5 pt-2 border-t border-emerald-100 text-[11px] text-emerald-700 font-medium">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span>Ed25519 digital signature verified • Tamper seal intact</span>
              </div>
            )}
          </div>
        ) : (
          <div className={`rounded-2xl border-2 ${c.border} ${c.bg} p-5 text-center shadow-sm space-y-3`}>
            <div className={`mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-white text-xl font-bold shadow-sm ${c.color}`}>
              {c.icon}
            </div>
            <div>
              <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${c.bg} ${c.color} border ${c.border} mb-1.5`}>
                {c.label}
              </span>
              <h1 className={`text-lg sm:text-xl font-bold ${c.color}`}>{c.title}</h1>
              <p className={`mt-1 text-xs sm:text-sm font-medium ${c.color} opacity-85 max-w-md mx-auto`}>
                {c.subtitle}
              </p>
            </div>
            {data.reason && (
              <p className={`text-xs ${c.color} opacity-80 max-w-sm mx-auto bg-white/70 rounded-lg p-2 border border-black/5`}>
                {data.reason}
              </p>
            )}
            <div className="pt-2 flex justify-center">
              <Link href="/verify" className="btn btn-primary text-xs py-2 px-4">
                Verify Another Document
              </Link>
            </div>
          </div>
        )}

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
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-center shadow-sm">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600 text-xl font-bold">
                      
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-amber-900">Protected document details</h3>
                    <p className="mt-1 text-xs text-amber-700">
                      This record is active, but its full evidence is protected. Use a PIN or one-time code to unlock the official proof.
                    </p>
                  </div>

                  {data.otp_available && (
                    <div className="rounded-2xl border border-amber-200 bg-white p-4 text-center shadow-sm">
                      <div>
                        <h3 className="text-sm font-semibold text-amber-900">One-time code</h3>
                        <p className="mt-1 text-xs text-slate-600">
                          Request a 6-digit verification code sent to the institution&apos;s registered email.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isRequestingOtp}
                        onClick={handleRequestOtp}
                        className="btn btn-primary mx-auto mt-4"
                      >
                        {isRequestingOtp ? "Requesting..." : otpRequested ? "Resend Code" : "Request Code"}
                      </button>
                      {otpRequested && (
                        <p className="mt-3 text-xs text-slate-600">
                          A one-time code has been sent to the registered email address. It expires in 15 minutes.
                        </p>
                      )}
                      <form onSubmit={handleVerifyOtp} className="mx-auto mt-4 flex max-w-xs gap-2">
                        <input
                          type="text"
                          maxLength={6}
                          pattern="[0-9]{6}"
                          placeholder="Verification code"
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))}
                          className="input text-center font-mono font-bold tracking-widest placeholder:tracking-normal w-full"
                          required
                        />
                        <button type="submit" disabled={isUnlocking} className="btn btn-primary px-4 whitespace-nowrap">
                          {isUnlocking ? "Verifying..." : "Verify"}
                        </button>
                      </form>
                      {unlockError && <p className="mt-3 text-xs font-semibold text-red-600">{unlockError}</p>}
                    </div>
                  )}

                  {!data.otp_available && data.details_locked && (
                    <div className="rounded-2xl border border-amber-200 bg-white p-4 text-center shadow-sm">
                      <div>
                        <h3 className="text-sm font-semibold text-amber-900">Unlock with PIN</h3>
                        <p className="mt-1 text-xs text-slate-600">
                          Enter the 6-digit verification PIN issued by the institution to reveal the official evidence.
                        </p>
                      </div>
                      <form onSubmit={handleUnlock} className="mx-auto mt-4 flex max-w-xs gap-2">
                        <input
                          type="text"
                          maxLength={6}
                          pattern="[0-9]{6}"
                          placeholder="PIN"
                          value={pinInput}
                          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
                          className="input text-center font-mono font-bold tracking-widest placeholder:tracking-normal w-full"
                          required
                        />
                        <button type="submit" disabled={isUnlocking} className="btn btn-primary px-4 whitespace-nowrap">
                          {isUnlocking ? "Unlocking..." : "Unlock"}
                        </button>
                      </form>
                      {unlockError && <p className="mt-3 text-xs font-semibold text-red-600">{unlockError}</p>}
                      {data.institution_name && (
                        <p className="mt-3 text-xs text-amber-600">
                          {data.institution_email ? (
                            <a
                              href={`mailto:${data.institution_email}?subject=Request Verification PIN for document ${data.public_document_id}&body=Hello,%0A%0AI need the verification PIN for document ID: ${data.public_document_id}%0A%0AThank you.`}
                              className="underline font-semibold hover:text-amber-800"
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
