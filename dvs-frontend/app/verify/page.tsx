"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Upload, FileSearch, Clock } from "lucide-react";
import QrScanner from "@/components/verify/QrScanner";
import { getRecentVerifications, rememberVerification } from "@/lib/recent-verifications";
import { apiFetch } from "@/lib/api";
import { errorToUserMessage } from "@/lib/user-facing-errors";
import VerificationResultCard from "@/components/verify/VerificationResultCard";
import { verifyHref, type VerifyData } from "@/lib/services/verification";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code: string } | null;
};

const VERIFY_TIMEOUT_MS = 20_000;

function VerifyIndexContent() {
  const [activeTab, setActiveTab] = useState<"id" | "file">("id");
  const [documentId, setDocumentId] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryDocId = searchParams.get("id") || searchParams.get("document_id");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (queryDocId && queryDocId.trim()) {
      router.replace(`/verify/${encodeURIComponent(queryDocId.trim())}`);
    }
  }, [queryDocId, router]);

  const [fileError, setFileError] = useState<string | null>(null);
  const [fileResultData, setFileResultData] = useState<VerifyData | null>(null);
  const [isVerifyingFile, setIsVerifyingFile] = useState(false);
  const [verifyStep, setVerifyStep] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    setRecent(getRecentVerifications());
  }, []);

  // Focus the input when switching to the ID tab
  useEffect(() => {
    if (activeTab === "id") {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [activeTab]);

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") setDragActive(true);
    else if (e.type === "dragleave") setDragActive(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.[0]) await processFile(e.dataTransfer.files[0]);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files?.[0]) await processFile(e.target.files[0]);
  };

  const processFile = async (file: File) => {
    if (file.type !== "application/pdf") {
      setFileError("Only PDF files are supported. Please upload the official stamped PDF.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setFileError("File is too large. Maximum size is 25 MB.");
      return;
    }

    setIsVerifyingFile(true);
    setIsSlow(false);
    setFileError(null);
    setVerifyStep("Uploading PDF…");

    const slowTimer = setTimeout(() => setIsSlow(true), 6000);
    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);

    const formData = new FormData();
    formData.append("file", file);

    try {
      setVerifyStep("Checking signature and registry…");
      const res = await apiFetch<ApiEnvelope<VerifyData>>("/verification/verify-file", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      if (!res.success) throw new Error(res.error?.message || "File verification failed.");

      const verifyData = res.data;
      if (
        verifyData.status === "NOT_FOUND" ||
        verifyData.status === "TAMPERED" ||
        verifyData.status === "REVOKED" ||
        verifyData.status === "REPLACED" ||
        verifyData.status === "EXPIRED"
      ) {
        setFileResultData(verifyData);
        setFileError(null);
      } else if (verifyData.public_document_id) {
        setRecent(rememberVerification(verifyData.public_document_id));
        router.push(`/verify/${encodeURIComponent(verifyData.public_document_id)}`);
      } else {
        setFileResultData(verifyData);
        setFileError(null);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setFileError(
          "Verification timed out. The server is taking too long to respond. Please try again or verify by Document ID instead."
        );
      } else {
        setFileError(errorToUserMessage(err, "verify"));
      }
    } finally {
      clearTimeout(slowTimer);
      clearTimeout(timeoutTimer);
      setIsVerifyingFile(false);
      setVerifyStep(null);
      setIsSlow(false);
    }
  };

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-xl space-y-6 animate-fade-in">
        <div>
          <Link
            href="/"
            className="tap inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-brand-700 transition-colors"
          >
            <span aria-hidden="true">←</span> Back to Home
          </Link>
        </div>

        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-lg bg-brand-50 text-brand-700 border border-brand-100">
            <FileSearch className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-brand-900">Verify a Document</h1>
          <p className="mt-2 text-sm text-slate-600">
            Confirm the authenticity of any credential issued on the DDVS platform — instantly and for free.
          </p>
        </div>

        {/* Tab Selection */}
        <div
          role="tablist"
          aria-label="Verification method"
          className="flex border-b border-slate-200"
        >
          <button
            role="tab"
            aria-selected={activeTab === "id"}
            aria-controls="tab-panel-id"
            id="tab-id"
            onClick={() => {
              setActiveTab("id");
              setFileError(null);
              setFileResultData(null);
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
            role="tab"
            aria-selected={activeTab === "file"}
            aria-controls="tab-panel-file"
            id="tab-file"
            onClick={() => {
              setActiveTab("file");
              setFileError(null);
              setFileResultData(null);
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

        {/* Tab: Document ID */}
        <div
          role="tabpanel"
          id="tab-panel-id"
          aria-labelledby="tab-id"
          hidden={activeTab !== "id"}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const normalized = documentId.trim().replace(/^['"\s]+|['"\s]+$/g, "");
              if (normalized) {
                setFileError(null);
                router.push(verifyHref(normalized, "id"));
              } else {
                setFileError("Please enter a Document ID to verify (e.g. RTB-DIP-2026-000001).");
                inputRef.current?.focus();
              }
            }}
            className="space-y-4"
            noValidate
          >
            <div className="rounded-lg border border-brand-100 bg-brand-50/70 px-4 py-3 text-xs leading-relaxed text-brand-900">
              <strong className="font-semibold">Have the paper certificate?</strong> Scan the QR
              code on it — it opens DDVS with the Document ID ready. You can also type the ID below.
            </div>

            <QrScanner onDetected={(id) => router.push(verifyHref(id, "qr"))} />

            <div className="flex items-center gap-3 text-xs text-slate-400" aria-hidden="true">
              <span className="h-px flex-1 bg-slate-200" />
              or type the ID
              <span className="h-px flex-1 bg-slate-200" />
            </div>

            <div>
              <label
                htmlFor="document-id-input"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Document ID
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="document-id-input"
                  ref={inputRef}
                  className="input font-mono flex-1"
                  placeholder="e.g. RTB-DIP-2026-000001"
                  value={documentId}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  aria-describedby={fileError ? "id-error" : "id-hint"}
                  aria-invalid={!!fileError}
                  onChange={(e) => {
                    setDocumentId(e.target.value);
                    if (fileError) setFileError(null);
                  }}
                />
                <button className="btn btn-primary whitespace-nowrap sm:shrink-0" type="submit">
                  Verify
                </button>
              </div>
              <p id="id-hint" className="mt-1.5 text-xs text-slate-500">
                The unique ID printed on the certificate — usually in the format
                INST-TYPE-YEAR-XXXXXX.
              </p>
            </div>

            {fileError && (
              <div
                id="id-error"
                role="alert"
                className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 font-medium"
              >
                {fileError}
              </div>
            )}
          </form>
        </div>

        {/* Tab: PDF Upload */}
        <div
          role="tabpanel"
          id="tab-panel-file"
          aria-labelledby="tab-file"
          hidden={activeTab !== "file"}
        >
          {fileResultData ? (
            <div className="space-y-4 animate-fade-in">
              <VerificationResultCard data={fileResultData} />
              <button
                type="button"
                onClick={() => {
                  setFileResultData(null);
                  setFileError(null);
                }}
                className="btn btn-outline w-full text-xs font-semibold py-2.5"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload Another PDF Document
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-slate-500">
                Upload the official stamped PDF from DDVS (with embedded QR code). Unregistered or
                unofficial copies will be rejected.
              </p>

              <div
                onDragEnter={handleDrag}
                onDragOver={handleDrag}
                onDragLeave={handleDrag}
                onDrop={handleDrop}
                role="region"
                aria-label="PDF upload area"
                className={`relative flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-all duration-200 ${
                  dragActive
                    ? "border-brand-600 bg-brand-50/50"
                    : "border-slate-300 hover:border-brand-400 bg-slate-50/50"
                }`}
              >
                <input
                  id="file-upload"
                  type="file"
                  className="hidden"
                  accept=".pdf,application/pdf"
                  aria-label="Upload PDF for verification"
                  onChange={handleFileChange}
                  disabled={isVerifyingFile}
                />

                {isVerifyingFile ? (
                  <div className="space-y-3" role="status" aria-live="polite">
                    <div
                      className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600"
                      aria-hidden="true"
                    />
                    <p className="text-sm font-semibold text-slate-700">
                      {verifyStep ?? "Verifying…"}
                    </p>
                    {isSlow && (
                      <div className="flex items-center justify-center gap-1.5 text-xs text-amber-700">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Taking longer than usual — please keep this page open.</span>
                      </div>
                    )}
                    {!isSlow && (
                      <p className="text-xs text-slate-500">
                        This may take a few seconds on mobile.
                      </p>
                    )}
                  </div>
                ) : (
                  <label htmlFor="file-upload" className="cursor-pointer space-y-3 block w-full">
                    <div
                      className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg bg-brand-50 text-brand-700 border border-brand-100"
                      aria-hidden="true"
                    >
                      <Upload className="h-6 w-6" />
                    </div>
                    <div>
                      <span className="text-sm font-semibold text-brand-700 hover:underline">
                        Click to upload
                      </span>{" "}
                      <span className="text-sm text-slate-500">or drag and drop</span>
                    </div>
                    <p className="text-xs text-slate-400">PDF only · max 25 MB</p>
                  </label>
                )}
              </div>

              {fileError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 p-4 text-center"
                >
                  <p className="text-xs font-semibold uppercase tracking-wide text-red-700">
                    Verification Failed
                  </p>
                  <p className="mt-2 text-sm font-medium text-red-800">{fileError}</p>
                  <button
                    type="button"
                    onClick={() => setFileError(null)}
                    className="mt-3 text-xs font-semibold text-red-600 underline hover:text-red-800"
                  >
                    Try again
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Recent Verifications */}
        {recent.length > 0 && (
          <nav aria-label="Recent verifications">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <span className="inline-block h-1 w-1 rounded-full bg-slate-300" aria-hidden="true" />
                Recent Verifications
              </p>
              <div className="flex flex-wrap gap-2">
                {recent.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => router.push(verifyHref(item, "id"))}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-600 shadow-sm transition-all hover:border-brand-300 hover:text-brand-700 hover:shadow active:scale-[0.97]"
                    aria-label={`Re-verify document ${item}`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          </nav>
        )}

        <p className="text-center text-sm text-slate-400">
          Are you an institution and want to join?{" "}
          <Link href="/register" className="font-medium text-brand-700 underline">
            Apply here
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function VerifyIndexPage() {
  return (
    <Suspense
      fallback={
        <div className="container-page py-16 text-center text-slate-400">
          <div className="card mx-auto max-w-xl py-12">
            <div
              className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600"
              aria-hidden="true"
            />
            <p className="mt-4 text-sm font-medium text-slate-600">
              Loading document verification…
            </p>
          </div>
        </div>
      }
    >
      <VerifyIndexContent />
    </Suspense>
  );
}
