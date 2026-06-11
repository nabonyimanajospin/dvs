"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getRecentVerifications, rememberVerification } from "@/lib/recent-verifications";

export default function VerifyIndexPage() {
  const [documentId, setDocumentId] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const router = useRouter();

  useEffect(() => {
    setRecent(getRecentVerifications());
  }, []);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const normalized = documentId.trim();
    if (!normalized) return;
    setRecent(rememberVerification(normalized));
    router.push(`/verify/${encodeURIComponent(normalized)}`);
  }

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-xl">
        <div className="mb-4">
          <Link href="/" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors">
            ← Back to Home
          </Link>
        </div>
        <div className="text-center">
          <p className="text-4xl">🔍</p>
          <h1 className="mt-3 text-2xl font-semibold text-brand-900">Verify a Document</h1>
          <p className="mt-2 text-slate-600">
            Enter the Document ID printed on the certificate, or scan the QR code.
          </p>
        </div>
        <form className="mt-6 flex gap-2" onSubmit={onSubmit}>
          <input
            className="input"
            placeholder="e.g. AUCA-DEG-2026-9A4F2B76C3D1"
            value={documentId}
            onChange={(e) => setDocumentId(e.target.value)}
            required
          />
          <button className="btn btn-primary whitespace-nowrap" type="submit">
            Verify
          </button>
        </form>
        {recent.length > 0 && (
          <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Recent Verifications</p>
            <div className="flex flex-wrap gap-2">
              {recent.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => router.push(`/verify/${encodeURIComponent(item)}`)}
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-600 transition-colors hover:border-brand-300 hover:text-brand-700"
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="mt-6 text-center text-sm text-slate-400">
          Are you an institution and want to join?{" "}
          <Link href="/register" className="font-medium text-brand-700 underline">
            Click here 👉
          </Link>
        </p>
      </div>
    </div>
  );
}
