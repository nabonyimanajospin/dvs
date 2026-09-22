"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { getRecentVerifications, rememberVerification } from "@/lib/recent-verifications";
import { apiFetch } from "@/lib/api";
import { errorToUserMessage } from "@/lib/user-facing-errors";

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

function VerifyIndexContent() {
  const [activeTab, setActiveTab] = useState<"id" | "file">("id");
  const [documentId, setDocumentId] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryDocId = searchParams.get("id") || searchParams.get("document_id");

  useEffect(() => {
    if (queryDocId && queryDocId.trim()) {
      router.replace(`/verify/${encodeURIComponent(queryDocId.trim())}`);
    }
  }, [queryDocId, router]);

  // File upload state
  const [fileError, setFileError] = useState<string | null>(null);
  const [isVerifyingFile, setIsVerifyingFile] = useState(false);
  const [verifyStep, setVerifyStep] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    setRecent(getRecentVerifications());
  }, []);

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
    setVerifyStep("Uploading PDF…");

    const formData = new FormData();
    formData.append("file", file);

    try {
      setVerifyStep("Checking signature and registry…");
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
          verifyData.reason ||
            "NOT VALID — This PDF is not registered on DDVS or is not the official stamped credential."
        );
      } else if (verifyData.public_document_id) {
        setRecent(rememberVerification(verifyData.public_document_id));
        // Detail page always re-checks the registry — do not pass status in the URL.
        router.push(`/verify/${encodeURIComponent(verifyData.public_document_id)}`);
      } else {
        setFileError(verifyData.reason || "This PDF could not be verified on DDVS.");
      }
    } catch (err) {
      setFileError(errorToUserMessage(err, "verify"));
    } finally {
      setIsVerifyingFile(false);
      setVerifyStep(null);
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
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const normalized = documentId.trim().replace(/^['"]+|['"]+$/g, "");
              if (normalized) {
                setFileError(null);
                router.push(`/verify/${encodeURIComponent(normalized)}`);
              } else {
                setFileError("Please enter a Document ID (e.g. RTB-DIP-2026-000001) to verify.");
              }
            }}
            className="space-y-4"
          >
            <div className="rounded-xl border border-brand-100 bg-brand-50/70 px-4 py-3 text-xs leading-relaxed text-brand-900">
              <strong className="font-semibold">Have the paper certificate?</strong> Scan the QR code with your phone camera — it opens DDVS with the Document ID ready. You can also type the ID below.
            </div>
            <p className="text-xs text-slate-500">
              Enter the unique Document ID printed on the certificate (for example, RTB-DIP-2026-000001).
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                className="input font-mono flex-1"
                placeholder="e.g. RTB-DIP-2026-000001"
                value={documentId}
                onChange={(e) => {
                  setDocumentId(e.target.value);
                  if (fileError) setFileError(null);
                }}
              />
              <button
                className="btn btn-primary whitespace-nowrap sm:shrink-0"
                type="submit"
              >
                Verify
              </button>
            </div>

            {fileError && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 font-medium">
                {fileError}
              </div>
            )}

            <div className="pt-1">
              <p className="text-xs text-slate-500 mb-1.5 font-medium">Quick Demo:</p>
              <button
                type="button"
                onClick={() => {
                  setDocumentId("RTB-DIP-2026-000001");
                  router.push("/verify/RTB-DIP-2026-000001");
                }}
                className="rounded-md border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-mono font-medium text-brand-700 hover:bg-brand-100 transition-colors"
              >
                Try sample ID: RTB-DIP-2026-000001 →
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-slate-500">
              Upload the official stamped PDF from DDVS (with embedded QR code). Unregistered or unofficial copies will be rejected.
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
                  <p className="text-sm font-semibold text-slate-700">{verifyStep ?? "Verifying…"}</p>
                  <p className="text-xs text-slate-500">PDF checks can take 10–30 seconds on a phone — please keep this page open.</p>
                </div>
              ) : (
                <label htmlFor="file-upload" className="cursor-pointer space-y-3 block w-full">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-600 text-xs font-semibold group-hover:scale-110 transition-transform">
                    PDF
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
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
                <p className="text-xs font-bold uppercase tracking-wide text-red-700">Not valid</p>
                <p className="mt-2 text-sm font-medium text-red-800">{fileError}</p>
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
            Click here:
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function VerifyIndexPage() {
  return (
    <Suspense fallback={
      <div className="container-page py-16 text-center text-slate-400">
        <div className="card mx-auto max-w-xl py-12">
          <p className="text-sm font-medium text-slate-600">Loading document verification...</p>
        </div>
      </div>
    }>
      <VerifyIndexContent />
    </Suspense>
  );
}

