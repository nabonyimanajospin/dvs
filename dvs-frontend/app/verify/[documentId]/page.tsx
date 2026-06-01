"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BACKEND_ORIGIN } from "@/lib/api";
import { verifyDocument, type VerifyData } from "@/lib/services/verification";

const STATUS_CONFIG: Record<string, { color: string; bg: string; border: string; label: string }> = {
  VERIFIED:  { color: "text-green-800",  bg: "bg-green-50",  border: "border-green-200",  label: "VERIFIED" },
  NOT_FOUND: { color: "text-slate-700",  bg: "bg-slate-50",  border: "border-slate-200",  label: "NOT FOUND" },
  REVOKED:   { color: "text-red-800",    bg: "bg-red-50",    border: "border-red-200",    label: "REVOKED" },
  EXPIRED:   { color: "text-amber-800",  bg: "bg-amber-50",  border: "border-amber-200",  label: "EXPIRED" },
  DISPUTED:  { color: "text-orange-800", bg: "bg-orange-50", border: "border-orange-200", label: "DISPUTED" },
  TAMPERED:  { color: "text-red-900",    bg: "bg-red-100",   border: "border-red-400",    label: "TAMPERED — DO NOT TRUST" },
};

const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  DEG: "Degree",
  TRN: "Training Certificate",
  CRS: "Course Certificate",
  LIC: "License",
  CRT: "Certificate",
};

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <tr className="border-b border-slate-100 last:border-b-0">
      <td className="py-2 pr-6 text-sm font-medium text-slate-500 w-40 align-top">{label}</td>
      <td className="py-2 text-sm text-slate-800">{value}</td>
    </tr>
  );
}

export default function VerifyDetailPage({ params }: { params: { documentId: string } }) {
  const { documentId } = params;
  const [data, setData] = useState<VerifyData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    verifyDocument(documentId)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Unexpected error"));
  }, [documentId]);

  if (error) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-xl text-center">
          <h1 className="mt-3 text-xl font-bold text-slate-700">Verification Failed</h1>
          <p className="mt-2 text-sm text-slate-500">{error}</p>
          <Link href="/verify" className="btn btn-outline mt-4">Try Again</Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-xl text-center">
          <p className="text-slate-400 text-sm">Verifying document...</p>
        </div>
      </div>
    );
  }

  const c = STATUS_CONFIG[data.status] ?? STATUS_CONFIG["NOT_FOUND"];
  const showDetails = data.status !== "NOT_FOUND" && data.status !== "TAMPERED";

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-2xl space-y-6">

        {/* Status banner */}
        <div className={`rounded-xl border ${c.border} ${c.bg} p-6 text-center`}>
          <p className={`text-3xl font-bold tracking-wide ${c.color}`}>{c.label}</p>
          {data.reason && (
            <p className={`mt-2 text-sm ${c.color} opacity-80 max-w-md mx-auto`}>{data.reason}</p>
          )}
        </div>

        {/* Cryptographic signature badge */}
        {data.status === "VERIFIED" && data.signature_verified && (
          <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-4 py-2 text-xs text-green-700">
            <span className="font-semibold">
              Cryptographic signature verified — this record has not been tampered with
            </span>
          </div>
        )}

        {/* Document ID */}
        <p className="text-center font-mono text-xs text-slate-400">{data.public_document_id}</p>

        {/* Document details */}
        {showDetails && (
          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
              Document Details
            </p>
            <table className="w-full">
              <tbody>
                <Row label="Holder Name" value={<span className="font-semibold">{data.holder_name}</span>} />
                <Row
                  label="Document Type"
                  value={DOCUMENT_TYPE_LABELS[data.document_type ?? ""] ?? data.document_type}
                />
                <Row label="Department" value={data.department} />
                <Row label="Grade / Class" value={data.grade_class} />
                <Row label="Issue Year" value={data.issue_year} />
                <Row
                  label="Institution"
                  value={
                    <span>
                      {data.institution_name}
                      {data.institution_code && (
                        <span className="ml-2 font-mono text-xs text-slate-400">
                          ({data.institution_code})
                        </span>
                      )}
                    </span>
                  }
                />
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

        {/* Record history */}
        {showDetails && data.created_at && (
          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
              Record History
            </p>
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

        {/* Supporting documents */}
        {showDetails && data.stamped_pdf_url && (
          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
              Supporting Documents
            </p>
            <a
              href={`${BACKEND_ORIGIN}${data.stamped_pdf_url}`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-outline text-sm"
            >
              View Official Certificate PDF
            </a>
            <p className="mt-2 text-xs text-slate-400">
              This is the institution's official copy stored in DVS, not the student's personal copy.
            </p>
          </div>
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

        <div className="text-center">
          <Link href="/verify" className="btn btn-outline text-sm">
            Verify Another Document
          </Link>
        </div>
      </div>
    </div>
  );
}
