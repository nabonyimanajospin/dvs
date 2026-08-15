"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { canRegisterDocuments } from "@/lib/services/auth";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { bulkRegisterDocuments, getBulkTemplateUrl, type BulkResult } from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

type Phase = "idle" | "uploading" | "processing" | "done";

function countCsvDataRows(text: string): number {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length <= 1) return 0;
  return lines.length - 1;
}

function downloadFailedRowsCsv(failed: { row: number; error: string }[]) {
  const header = "row,error";
  const body = failed.map((item) => {
    const err = item.error.replace(/"/g, '""');
    return `${item.row},"${err}"`;
  });
  const blob = new Blob([[header, ...body].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ddvs_bulk_errors.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function ProgressPanel({
  phase,
  mode,
  elapsedSec,
  expectedRows,
}: {
  phase: Phase;
  mode: "preview" | "commit";
  elapsedSec: number;
  expectedRows: number | null;
}) {
  if (phase === "idle" || phase === "done") return null;
  const steps =
    mode === "preview"
      ? [
          { id: "uploading", label: "Uploading CSV + ZIP" },
          { id: "processing", label: "Validating rows & matching PDFs" },
        ]
      : [
          { id: "uploading", label: "Uploading files" },
          { id: "processing", label: "Registering, stamping & signing each document" },
        ];
  return (
    <div className="mt-6 rounded-2xl border border-brand-200 bg-brand-50/50 p-5">
      <p className="text-sm font-semibold text-brand-900">
        {mode === "preview" ? "Running preview…" : "Registering documents…"}
      </p>
      <p className="mt-1 text-xs text-brand-800/80">
        {expectedRows != null && expectedRows > 0
          ? `About ${expectedRows} row(s) in the CSV. Large batches take longer — please keep this tab open.`
          : "Large batches take longer — please keep this tab open."}
      </p>
      <ol className="mt-4 space-y-2">
        {steps.map((step) => {
          const active = phase === step.id;
          const done =
            (step.id === "uploading" && phase === "processing") ||
            (step.id === "processing" && false);
          return (
            <li key={step.id} className="flex items-center gap-2 text-sm">
              <span
                className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                  done
                    ? "bg-brand-700 text-white"
                    : active
                      ? "bg-brand-500 text-white animate-pulse"
                      : "bg-slate-200 text-slate-500"
                }`}
              >
                {done ? "✓" : active ? "…" : ""}
              </span>
              <span className={active || done ? "text-slate-800 font-medium" : "text-slate-400"}>
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/80">
        <div
          className="h-full rounded-full bg-brand-600 transition-all duration-500"
          style={{ width: phase === "uploading" ? "35%" : "75%" }}
        />
      </div>
      <p className="mt-2 text-[11px] text-slate-500">Elapsed {elapsedSec}s</p>
    </div>
  );
}

export default function BulkRegisterPage() {
  const router = useRouter();
  const { user: currentUser } = useDashboardAuth();
  const accessDenied = !canRegisterDocuments(currentUser.role);
  const csvRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [runMode, setRunMode] = useState<"preview" | "commit">("preview");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [expectedRows, setExpectedRows] = useState<number | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [csvName, setCsvName] = useState<string | null>(null);
  const [zipName, setZipName] = useState<string | null>(null);
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [isPreview, setIsPreview] = useState(false);
  const [stagedCsv, setStagedCsv] = useState<File | null>(null);
  const [stagedZip, setStagedZip] = useState<File | null>(null);

  useEffect(() => {
    if (error) showToast(error, "error");
  }, [error]);

  useEffect(() => {
    if (!loading) return;
    setElapsedSec(0);
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [loading]);

  const pendingHint = useMemo(() => {
    if (!result || isPreview) return false;
    return result.registered.some((r) => r.status === "pending_approval");
  }, [result, isPreview]);

  if (accessDenied) {
    return (
      <div className="container-page">
        <PageHeader title="Bulk register documents" />
        <p className="mt-4 text-sm text-slate-600">You do not have permission to register documents.</p>
      </div>
    );
  }

  async function prepareExpectedRows(csv: File) {
    try {
      const text = await csv.text();
      setExpectedRows(countCsvDataRows(text));
    } catch {
      setExpectedRows(null);
    }
  }

  async function runPreview() {
    const csv = csvRef.current?.files?.[0];
    const zip = zipRef.current?.files?.[0];
    if (!csv) {
      setError("Select a CSV file.");
      return;
    }
    if (!zip) {
      setError("Select a ZIP file containing the PDFs.");
      return;
    }
    setLoading(true);
    setRunMode("preview");
    setPhase("uploading");
    setError(null);
    setResult(null);
    setIsPreview(false);
    await prepareExpectedRows(csv);
    try {
      // Let UI paint the uploading step, then move to processing
      await new Promise((r) => setTimeout(r, 120));
      setPhase("processing");
      const res = await bulkRegisterDocuments(csv, zip, termsAgreed, true);
      setResult(res);
      setIsPreview(true);
      setStagedCsv(csv);
      setStagedZip(zip);
      setPhase("done");
      if (res.failed_count > 0) {
        showToast(`Preview found ${res.failed_count} issue(s) to fix.`, "error");
      } else {
        showToast(`Preview OK — ${res.registered_count} document(s) ready.`, "success");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview failed");
      setPhase("idle");
    } finally {
      setLoading(false);
    }
  }

  async function runCommit() {
    if (!stagedCsv || !stagedZip) {
      setError("Run a preview first.");
      return;
    }
    setLoading(true);
    setRunMode("commit");
    setPhase("uploading");
    setError(null);
    await prepareExpectedRows(stagedCsv);
    try {
      await new Promise((r) => setTimeout(r, 120));
      setPhase("processing");
      const res = await bulkRegisterDocuments(stagedCsv, stagedZip, termsAgreed, false);
      setResult(res);
      setIsPreview(false);
      setStagedCsv(null);
      setStagedZip(null);
      setPhase("done");
      if (res.registered_count > 0) {
        showToast(`Registered ${res.registered_count} document(s).`, "success");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk registration failed");
      setPhase("idle");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container-page max-w-3xl">
      <PageHeader
        title="Bulk register documents"
        subtitle="Upload a CSV of metadata and a ZIP of PDFs. Each row must name its PDF."
      />

      <div className="mt-6 space-y-4 border border-slate-200 bg-white p-6 text-sm text-slate-700 rounded-2xl">
        <p className="font-semibold text-[var(--ddvs-ink)]">How it works</p>
        <ol className="list-decimal space-y-2 pl-5 leading-relaxed">
          <li>
            Download the CSV template and fill one row per document. Include{" "}
            <span className="font-mono text-xs">pdf_filename</span> for each row.
          </li>
          <li>
            Put the matching PDF files into a ZIP (filenames must match the CSV, case-insensitive).
          </li>
          <li>Preview first, then confirm to register. Security (QR stamp + signature) follows the same rules as single issue.</li>
        </ol>
        <a href={getBulkTemplateUrl()} className="btn btn-outline text-sm" download>
          Download CSV template
        </a>
      </div>

      <div className="mt-8 space-y-5">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">CSV file</label>
          <input
            ref={csvRef}
            type="file"
            accept=".csv,text/csv"
            className="input"
            disabled={loading}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setCsvName(f?.name ?? null);
              setIsPreview(false);
              setStagedCsv(null);
              setResult(null);
              if (f) void prepareExpectedRows(f);
              else setExpectedRows(null);
            }}
          />
          {csvName && (
            <p className="mt-1 text-xs text-slate-500">
              {csvName}
              {expectedRows != null ? ` · ${expectedRows} data row(s)` : ""}
            </p>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">ZIP of PDFs</label>
          <input
            ref={zipRef}
            type="file"
            accept=".zip,application/zip"
            className="input"
            disabled={loading}
            onChange={(e) => {
              setZipName(e.target.files?.[0]?.name ?? null);
              setIsPreview(false);
              setStagedZip(null);
              setResult(null);
            }}
          />
          {zipName && <p className="mt-1 text-xs text-slate-500">{zipName}</p>}
        </div>

        <label className="flex items-start gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            className="mt-1"
            checked={termsAgreed}
            disabled={loading}
            onChange={(e) => setTermsAgreed(e.target.checked)}
          />
          <span>
            I agree to the custom Document ID terms (required only if the CSV includes custom IDs).
          </span>
        </label>

        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn btn-outline" disabled={loading} onClick={() => void runPreview()}>
            Preview (dry run)
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading || !isPreview || !result || result.registered_count === 0}
            onClick={() => void runCommit()}
          >
            Confirm registration
          </button>
          <button type="button" className="btn btn-outline" disabled={loading} onClick={() => router.push("/dashboard/documents")}>
            Back to documents
          </button>
        </div>
      </div>

      <ProgressPanel phase={phase} mode={runMode} elapsedSec={elapsedSec} expectedRows={expectedRows} />

      {result && phase !== "uploading" && phase !== "processing" && (
        <div className="mt-10 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Total</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{result.total}</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-600">
                {isPreview ? "Would register" : "Registered"}
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-900">{result.registered_count}</p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50 p-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-red-600">Failed</p>
              <p className="mt-1 text-2xl font-bold text-red-900">{result.failed_count}</p>
            </div>
          </div>

          <div className="border border-slate-200 bg-slate-50 p-4 text-sm rounded-xl">
            <p className="font-semibold text-[var(--ddvs-ink)]">
              {isPreview ? "Preview result" : "Registration result"}
            </p>
            {isPreview && result.registered_count > 0 && (
              <p className="mt-2 text-xs text-slate-500">
                Nothing has been saved yet. Confirm registration to write these documents.
              </p>
            )}
            {pendingHint && (
              <p className="mt-2 text-xs text-amber-800">
                Some documents are pending approval. An institution admin can approve them in bulk from Pending Approvals.
              </p>
            )}
          </div>

          {result.registered.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table>
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Holder</th>
                    <th>PDF</th>
                    <th>Document ID</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {result.registered.map((item) => (
                    <tr key={`${item.row}-${item.public_document_id}`}>
                      <td>{item.row}</td>
                      <td>{item.holder_name}</td>
                      <td className="font-mono text-xs">{(item as { pdf_filename?: string }).pdf_filename || "—"}</td>
                      <td className="font-mono text-xs">{item.public_document_id}</td>
                      <td>{item.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {result.failed.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-red-800">
                  {result.failed_count} row(s) need fixing before you can register.
                </p>
                <button
                  type="button"
                  className="btn btn-outline text-sm"
                  onClick={() => downloadFailedRowsCsv(result.failed)}
                >
                  Download errors CSV
                </button>
              </div>
              <div className="overflow-x-auto border border-red-200 rounded-xl">
              <table>
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {result.failed.map((item) => (
                    <tr key={`${item.row}-${item.error}`}>
                      <td>{item.row}</td>
                      <td className="text-red-700">{item.error}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}

          {!isPreview && result.registered_count > 0 && (
            <div className="flex flex-wrap gap-3">
              <Link href="/dashboard/documents" className="btn btn-primary inline-flex">
                View documents
              </Link>
              {pendingHint && (
                <Link href="/dashboard/documents/pending" className="btn btn-outline inline-flex">
                  Open pending approvals
                </Link>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
