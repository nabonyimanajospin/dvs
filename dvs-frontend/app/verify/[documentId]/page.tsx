"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { verifyDocument, type VerifyData } from "@/lib/services/verification";

const config: Record<string, { icon: string; color: string; bg: string; border: string; label: string }> = {
  VERIFIED:  { icon: "✅", color: "text-green-800",  bg: "bg-green-50",  border: "border-green-200",  label: "VERIFIED" },
  NOT_FOUND: { icon: "🔍", color: "text-slate-700",  bg: "bg-slate-50",  border: "border-slate-200",  label: "NOT FOUND" },
  REVOKED:   { icon: "🚫", color: "text-red-800",    bg: "bg-red-50",    border: "border-red-200",    label: "REVOKED" },
  EXPIRED:   { icon: "⏰", color: "text-amber-800",  bg: "bg-amber-50",  border: "border-amber-200",  label: "EXPIRED" },
  DISPUTED:  { icon: "⚖️", color: "text-orange-800", bg: "bg-orange-50", border: "border-orange-200", label: "DISPUTED" },
  TAMPERED:  { icon: "🚨", color: "text-red-900",    bg: "bg-red-100",   border: "border-red-400",    label: "TAMPERED — DO NOT TRUST" },
};

export default function VerifyDetailPage({ params }: { params: Promise<{ documentId: string }> }) {
  const { documentId } = use(params);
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
          <div className="text-4xl">⚠️</div>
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
          <p className="text-slate-400 text-sm">Verifying...</p>
        </div>
      </div>
    );
  }

  const c = config[data.status] ?? config["NOT_FOUND"];
  const showDetails = data.status !== "NOT_FOUND" && data.status !== "TAMPERED";

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-xl">

        {/* Status banner */}
        <div className={`rounded-xl border ${c.border} ${c.bg} p-5 text-center`}>
          <div className="text-4xl">{c.icon}</div>
          <h1 className={`mt-2 text-2xl font-bold ${c.color}`}>{c.label}</h1>
          {data.reason && (
            <p className={`mt-2 text-sm ${c.color} opacity-80`}>{data.reason}</p>
          )}
        </div>

        {/* Signature verified badge */}
        {data.status === "VERIFIED" && data.signature_verified && (
          <div className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-xs text-green-700">
            <span>🔐</span>
            <span className="font-semibold">Digital signature verified — record has not been tampered with</span>
          </div>
        )}

        <p className="mt-4 text-center font-mono text-xs text-slate-400">
          {data.public_document_id}
        </p>

        {/* Document details */}
        {showDetails && (
          <div className="mt-5 space-y-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-400">
              Document Details
            </h2>
            <table className="w-full text-sm">
              <tbody>
                <tr>
                  <td className="py-2 pr-4 font-medium text-slate-500 w-40">Holder Name</td>
                  <td className="py-2 text-slate-800 font-semibold">{data.holder_name}</td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 font-medium text-slate-500">Type</td>
                  <td className="py-2 text-slate-800">{data.document_type}</td>
                </tr>
                {data.grade_class && (
                  <tr>
                    <td className="py-2 pr-4 font-medium text-slate-500">Grade / Class</td>
                    <td className="py-2 text-slate-800">{data.grade_class}</td>
                  </tr>
                )}
                <tr>
                  <td className="py-2 pr-4 font-medium text-slate-500">Issue Year</td>
                  <td className="py-2 text-slate-800">{data.issue_year}</td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 font-medium text-slate-500">Institution</td>
                  <td className="py-2 text-slate-800">
                    {data.institution_name}
                    {data.institution_code && (
                      <span className="ml-2 font-mono text-xs text-slate-400">
                        ({data.institution_code})
                      </span>
                    )}
                  </td>
                </tr>
                {data.revoked_at && (
                  <tr>
                    <td className="py-2 pr-4 font-medium text-slate-500">Revoked On</td>
                    <td className="py-2 text-red-700">
                      {new Date(data.revoked_at).toLocaleDateString()}
                    </td>
                  </tr>
                )}
                {data.expires_at && (
                  <tr>
                    <td className="py-2 pr-4 font-medium text-slate-500">Expires</td>
                    <td className="py-2 text-amber-700">
                      {new Date(data.expires_at).toLocaleDateString()}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Dispute option */}
        {data.status === "REVOKED" && (
          <div className="mt-5 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-800">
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

        <div className="mt-6 text-center">
          <Link href="/verify" className="btn btn-outline text-sm">
            Verify Another Document
          </Link>
        </div>
      </div>
    </div>
  );
}
