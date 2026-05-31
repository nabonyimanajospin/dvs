"use client";

import { use, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code: string } | null;
};

export default function DisputePage({
  params,
}: {
  params: Promise<{ documentId: string }>;
}) {
  const { documentId } = use(params);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDispute() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ApiEnvelope<{ status: string }>>(`/documents/${encodeURIComponent(documentId)}/dispute`, {
        method: "POST",
      });
      if (!res.success) throw new Error(res.error?.message || "Failed to submit dispute");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          <div className="text-4xl">⚖️</div>
          <h1 className="mt-3 text-2xl font-bold text-orange-800">Dispute Submitted</h1>
          <p className="mt-3 text-slate-600">
            Your dispute has been recorded. Anyone verifying this document will now see
            that the revocation is being contested.
          </p>
          <p className="mt-2 text-sm text-slate-500">
            Contact the issuing institution directly to resolve this matter.
          </p>
          <div className="mt-6">
            <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline">
              Back to Document
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-md">
        <div className="text-center">
          <div className="text-4xl">⚖️</div>
          <h1 className="mt-3 text-2xl font-bold text-orange-800">Dispute This Revocation</h1>
          <p className="mt-3 text-slate-600">
            Document ID: <span className="font-mono text-sm">{documentId}</span>
          </p>
          <p className="mt-3 text-sm text-slate-500">
            By submitting this dispute, you are stating that you believe the revocation
            of this document is incorrect. This will be visible to anyone who verifies
            this document.
          </p>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            ❌ {error}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3">
          <button
            className="btn btn-primary w-full"
            onClick={handleDispute}
            disabled={loading}
            type="button"
          >
            {loading ? "Submitting..." : "Confirm — Flag as Disputed"}
          </button>
          <Link href={`/verify/${encodeURIComponent(documentId)}`} className="btn btn-outline w-full text-center">
            Cancel
          </Link>
        </div>
      </div>
    </div>
  );
}
