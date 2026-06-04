"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function VerifyIndexPage() {
  const [documentId, setDocumentId] = useState("");
  const router = useRouter();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!documentId.trim()) return;
    router.push(`/verify/${encodeURIComponent(documentId.trim())}`);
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
