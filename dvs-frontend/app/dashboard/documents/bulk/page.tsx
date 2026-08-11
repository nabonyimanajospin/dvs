"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { canRegisterDocuments } from "@/lib/services/auth";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { bulkRegisterDocuments, getBulkTemplateUrl, type BulkResult } from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

export default function BulkRegisterPage() {
  const router = useRouter();
  const { user: currentUser } = useDashboardAuth();
  const accessDenied = !canRegisterDocuments(currentUser.role);
  const csvRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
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

  if (accessDenied) {
    return (
      <div className="container-page">
        <PageHeader title="Bulk register documents" />
        <p className="mt-4 text-sm text-slate-600">You do not have permission to register documents.</p>
      </div>
    );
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
    setError(null);
    setResult(null);
    setIsPreview(false);
    try {
      const res = await bulkRegisterDocuments(csv, zip, termsAgreed, true);
      setResult(res);
      setIsPreview(true);
      setStagedCsv(csv);
      setStagedZip(zip);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview failed");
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
    setError(null);
    try {
      const res = await bulkRegisterDocuments(stagedCsv, stagedZip, termsAgreed, false);
      setResult(res);
      setIsPreview(false);
      setStagedCsv(null);
      setStagedZip(null);
      if (res.registered_count > 0) {
        showToast(`Registered ${res.registered_count} document(s).`, "success");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk registration failed");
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

      <div className="mt-6 space-y-4 border border-slate-200 bg-white p-6 text-sm text-slate-700">
        <p className="font-semibold text-[var(--ddvs-ink)]">How it works</p>
        <ol className="list-decimal space-y-2 pl-5 leading-relaxed">
          <li>
            Download the CSV template and fill one row per document. Include{" "}
            <span className="font-mono text-xs">pdf_filename</span> for each row.
          </li>
          <li>
            Put the matching PDF files into a ZIP (filenames must match the CSV, case-insensitive).
          </li>
          <li>Preview first, then confirm to register.</li>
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
            onChange={(e) => setCsvName(e.target.files?.[0]?.name ?? null)}
          />
          {csvName && <p className="mt-1 text-xs text-slate-500">{csvName}</p>}
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">ZIP of PDFs</label>
          <input
            ref={zipRef}
            type="file"
            accept=".zip,application/zip"
            className="input"
            onChange={(e) => setZipName(e.target.files?.[0]?.name ?? null)}
          />
          {zipName && <p className="mt-1 text-xs text-slate-500">{zipName}</p>}
        </div>

        <label className="flex items-start gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            className="mt-1"
            checked={termsAgreed}
            onChange={(e) => setTermsAgreed(e.target.checked)}
          />
          <span>
            I agree to the custom Document ID terms (required only if the CSV includes custom IDs).
          </span>
        </label>

        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn btn-outline" disabled={loading} onClick={() => void runPreview()}>
            {loading && isPreview === false && !result ? "Working..." : "Preview (dry run)"}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading || !isPreview || !result || result.registered_count === 0}
            onClick={() => void runCommit()}
          >
            {loading && isPreview ? "Registering..." : "Confirm registration"}
          </button>
          <button type="button" className="btn btn-outline" onClick={() => router.push("/dashboard/documents")}>
            Back to documents
          </button>
        </div>
      </div>

      {result && (
        <div className="mt-10 space-y-4">
          <div className="border border-slate-200 bg-slate-50 p-4 text-sm">
            <p className="font-semibold text-[var(--ddvs-ink)]">
              {isPreview ? "Preview result" : "Registration result"}
            </p>
            <p className="mt-2 text-slate-600">
              Total {result.total} · Registered {result.registered_count} · Failed {result.failed_count}
            </p>
            {isPreview && result.registered_count > 0 && (
              <p className="mt-2 text-xs text-slate-500">
                Nothing has been saved yet. Confirm registration to write these documents.
              </p>
            )}
          </div>

          {result.registered.length > 0 && (
            <div className="overflow-x-auto border border-slate-200">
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
            <div className="overflow-x-auto border border-red-200">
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
          )}

          {!isPreview && result.registered_count > 0 && (
            <Link href="/dashboard/documents" className="btn btn-primary inline-flex">
              View documents
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
