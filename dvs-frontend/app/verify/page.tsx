"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getRecentVerifications, rememberVerification } from "@/lib/recent-verifications";
import { apiFetch } from "@/lib/api";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code: string } | null;
};

type VerifyData = {
  status: "VERIFIED" | "NOT_FOUND" | "REVOKED" | "EXPIRED" | "DISPUTED" | "TAMPERED" | "RATE_LIMITED";
  public_document_id: string;
  reason?: string;
};

export default function VerifyIndexPage() {
  const [activeTab, setActiveTab] = useState<"id" | "file">("id");
  const [documentId, setDocumentId] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const router = useRouter();

  // File upload state
  const [fileError, setFileError] = useState<string | null>(null);
  const [isVerifyingFile, setIsVerifyingFile] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    setRecent(getRecentVerifications());
  }, []);

  function onSubmitId(e: FormEvent) {
    e.preventDefault();
    const normalized = documentId.trim();
    if (!normalized) return;
    setRecent(rememberVerification(normalized));
    router.push(`/verify/${encodeURIComponent(normalized)}`);
  }

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      await processFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      await processFile(e.target.files[0]);
    }
  };

  const processFile = async (file: File) => {
    if (file.type !== "application/pdf") {
      setFileError("Only PDF files are supported for signature verification.");
      return;
    }
    setIsVerifyingFile(true);
    setFileError(null);

    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await apiFetch<ApiEnvelope<VerifyData>>("/verification/verify-file", {
        method: "POST",
        body: formData,
      });

      if (!res.success) {
        throw new Error(res.error?.message || "File verification failed.");
      }

      const verifyData = res.data;
      if (verifyData.status === "NOT_FOUND") {
        setFileError(
          "Verification Failed: This document's hash does not match any registered credentials on DDVS. It may have been altered or was never registered."
        );
      } else {
        // Remember verification and redirect to standard verification page
        setRecent(rememberVerification(verifyData.public_document_id));
        router.push(`/verify/${encodeURIComponent(verifyData.public_document_id)}`);
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Unexpected error occurred during verification.");
    } finally {
      setIsVerifyingFile(false);
    }
  };

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-xl space-y-6">
        <div className="mb-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors"
          >
            ← Back to Home
          </Link>
        </div>
        
        <div className="text-center">
          <p className="text-4xl">🔍</p>
          <h1 className="mt-3 text-2xl font-bold text-brand-900">Verify a Document</h1>
          <p className="mt-2 text-sm text-slate-600">
            Verify the authenticity of any credential issued on the DDVS platform.
          </p>
        </div>

        {/* Tab Selection */}
        <div className="flex border-b border-slate-200">
          <button
            onClick={() => {
              setActiveTab("id");
              setFileError(null);
            }}
            className={`flex-1 py-3 text-sm font-semibold border-b-2 transition-all duration-200 ${
              activeTab === "id"
                ? "border-brand-600 text-brand-600"
                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
            }`}
          >
            By Document ID
          </button>
          <button
            onClick={() => {
              setActiveTab("file");
              setFileError(null);
            }}
            className={`flex-1 py-3 text-sm font-semibold border-b-2 transition-all duration-200 ${
              activeTab === "file"
                ? "border-brand-600 text-brand-600"
                : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
            }`}
          >
            By PDF Upload
          </button>
        </div>

        {activeTab === "id" ? (
          <div className="space-y-4">
            <p className="text-xs text-slate-500">
              Enter the unique Document ID printed on the certificate to retrieve its registration status.
            </p>
            <form className="flex gap-2" onSubmit={onSubmitId}>
              <input
                className="input font-mono"
                placeholder="e.g. AUCA-DEG-2026-9A4F2B76C3D1"
                value={documentId}
                onChange={(e) => setDocumentId(e.target.value)}
                required
              />
              <button className="btn btn-primary whitespace-nowrap" type="submit">
                Verify
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-slate-500">
              Upload the original PDF document. We will securely calculate its digital signature to verify it.
            </p>

            <div
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              className={`relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-all duration-200 ${
                dragActive
                  ? "border-brand-600 bg-brand-50/50"
                  : "border-slate-300 hover:border-brand-400 bg-slate-50/50"
              }`}
            >
              <input
                id="file-upload"
                type="file"
                className="hidden"
                accept=".pdf"
                onChange={handleFileChange}
                disabled={isVerifyingFile}
              />
              
              {isVerifyingFile ? (
                <div className="space-y-3">
                  <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
                  <p className="text-sm font-semibold text-slate-600">Verifying signature integrity...</p>
                </div>
              ) : (
                <label htmlFor="file-upload" className="cursor-pointer space-y-3 block w-full">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-600 text-2xl group-hover:scale-110 transition-transform">
                    📄
                  </div>
                  <div>
                    <span className="text-sm font-semibold text-brand-700 hover:underline">
                      Click to upload
                    </span>{" "}
                    <span className="text-sm text-slate-500">or drag and drop</span>
                  </div>
                  <p className="text-xs text-slate-400">PDF documents only</p>
                </label>
              )}
            </div>

            {fileError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                <p className="text-xs font-medium text-red-800">{fileError}</p>
              </div>
            )}
          </div>
        )}

        {recent.length > 0 && (
          <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              Recent Verifications
            </p>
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

        <p className="text-center text-sm text-slate-400">
          Are you an institution and want to join?{" "}
          <Link href="/register" className="font-medium text-brand-700 underline">
            Click here 👉
          </Link>
        </p>
      </div>
    </div>
  );
}
