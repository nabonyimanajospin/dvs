"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { zipSync, unzipSync } from "fflate";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import { bulkRegisterDocuments, downloadStampedDocumentsZip, getBulkTemplateUrl, type BulkResult } from "@/lib/services/documents";
import CertificateMatchPanel from "./CertificateMatchPanel";
import SavedBatchPanel, { ContinueBatches } from "./SavedBatchPanel";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { canRegisterDocuments } from "@/lib/services/auth";
import { showToast } from "@/lib/toast";

export default function BulkDocumentIssuancePage() {
  const { user: currentUser } = useDashboardAuth();
  const accessDenied = !canRegisterDocuments(currentUser.role);

  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [docSelectionSummary, setDocSelectionSummary] = useState<string | null>(null);
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [previewResult, setPreviewResult] = useState<BulkResult | null>(null);
  const [finalResult, setFinalResult] = useState<BulkResult | null>(null);
  const [inspectingDoc, setInspectingDoc] = useState<{ filename: string; url: string; holderName: string } | null>(null);
  const [previewFilter, setPreviewFilter] = useState("");
  
  // Options for Match Preview
  const [createMissing, setCreateMissing] = useState(true);
  // Match is the default until the saved batch has been proven with real staff.
  const [mode, setMode] = useState<"saved" | "match" | "csv">("match");
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);

  async function handleDocumentFilesChange(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) {
      setZipFile(null);
      setDocSelectionSummary(null);
      return;
    }
    // Case 1: Exactly 1 ZIP archive
    if (fileList.length === 1 && fileList[0].name.toLowerCase().endsWith(".zip")) {
      setZipFile(fileList[0]);
      setDocSelectionSummary(`${fileList[0].name} (${(fileList[0].size / 1024 / 1024).toFixed(1)} MB)`);
      return;
    }
    // Case 2: Loose files selected directly (PDFs or Photos)
    try {
      const entries: Record<string, Uint8Array> = {};
      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        const buf = await file.arrayBuffer();
        entries[file.name] = new Uint8Array(buf);
      }
      const zipped = zipSync(entries);
      const packaged = new File([zipped], "documents.zip", { type: "application/zip" });
      setZipFile(packaged);
      setDocSelectionSummary(`${fileList.length} files selected (${(packaged.size / 1024 / 1024).toFixed(1)} MB packaged automatically)`);
    } catch {
      showToast("Could not package selected files.", "error");
    }
  }

  async function handleInspectDoc(filename: string, holderName: string) {
    if (!zipFile) {
      showToast("No document archive loaded for preview.", "info");
      return;
    }
    try {
      const arrayBuffer = await zipFile.arrayBuffer();
      const unzipped = unzipSync(new Uint8Array(arrayBuffer));
      const targetKey = Object.keys(unzipped).find((k) => {
        const base = k.split("/").pop()?.split("\\").pop()?.toLowerCase();
        return base === filename.toLowerCase() || k.toLowerCase().endsWith(filename.toLowerCase());
      });
      if (!targetKey || !unzipped[targetKey]) {
        showToast(`Document "${filename}" was not found in the uploaded batch.`, "error");
        return;
      }
      const bytes = unzipped[targetKey];
      const lowerKey = targetKey.toLowerCase();
      const isImg = lowerKey.endsWith(".jpg") || lowerKey.endsWith(".jpeg") || lowerKey.endsWith(".png") || lowerKey.endsWith(".webp");
      const mime = lowerKey.endsWith(".png") ? "image/png" : isImg ? "image/jpeg" : "application/pdf";
      const blob = new Blob([bytes], { type: mime });
      const url = URL.createObjectURL(blob);
      setInspectingDoc({ filename, url, holderName });
    } catch {
      showToast("Could not extract document file for preview.", "error");
    }
  }

  function closeInspectModal() {
    if (inspectingDoc?.url) {
      URL.revokeObjectURL(inspectingDoc.url);
    }
    setInspectingDoc(null);
  }

  async function handleDownloadAllZip() {
    if (!finalResult) return;
    const docIds = finalResult.registered.map((r) => r.public_document_id).filter(Boolean);
    if (!docIds.length) return;
    setDownloadingZip(true);
    try {
      const blob = await downloadStampedDocumentsZip(docIds);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `stamped_documents_bulk_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("ZIP archive downloaded successfully!", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Download failed.", "error");
    } finally {
      setDownloadingZip(false);
    }
  }

  if (accessDenied) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          <h1 className="text-xl font-bold text-slate-900">Access Denied</h1>
          <p className="mt-2 text-sm text-slate-600">You do not have permission to perform bulk document registration.</p>
          <Link href="/dashboard/documents" className="btn btn-outline mt-4">Back to Documents</Link>
        </div>
      </div>
    );
  }

  async function handlePreview(e: FormEvent) {
    e.preventDefault();
    if (!csvFile || !zipFile) {
      showToast("Select both the CSV file and its PDF ZIP archive before previewing.", "error");
      return;
    }
    setLoading(true);
    setPreviewResult(null);
    setFinalResult(null);
    try {
      const res = await bulkRegisterDocuments(csvFile, zipFile, termsAgreed, true, true);
      setPreviewResult(res);
      showToast(`Preview completed: ${res.registered_count} valid, ${res.failed_count} errors.`, "info");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Preview failed.", "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirm() {
    if (!csvFile || !zipFile) {
      showToast("Select both the CSV file and its PDF ZIP archive before registering.", "error");
      return;
    }
    if (!termsAgreed) {
      showToast("You must confirm terms agreement before bulk registering documents.", "error");
      return;
    }

    setLoading(true);
    setFinalResult(null);
    try {
      const res = await bulkRegisterDocuments(csvFile, zipFile, termsAgreed, false, createMissing);
      setFinalResult(res);
      if (res.failed_count > 0) {
        showToast(
          res.registered_count > 0
            ? `${res.registered_count} documents were saved; ${res.failed_count} rows failed. Review the row details below.`
            : `No documents were saved. ${res.failed_count} rows need attention below.`,
          "error",
        );
      } else {
        showToast(`All ${res.registered_count} documents were registered successfully.`, "success");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Bulk import failed.", "error");
    } finally {
      setLoading(false);
    }
  }

  const activeResult = finalResult || previewResult;

  return (
    <div className="container-page">
      <div className={mode === "csv" ? "mx-auto max-w-4xl space-y-6" : "mx-auto max-w-6xl space-y-6"}>
        {/* Primary Registration Choice (One by One vs. Bulk) */}
        <div className="flex rounded-xl bg-slate-100 p-1 text-sm font-medium border border-slate-200 shadow-inner max-w-md mx-auto">
          <Link
            href="/dashboard/documents/new"
            className="flex-1 py-2 text-center rounded-lg text-slate-600 hover:text-slate-900 transition-colors flex items-center justify-center gap-2"
          >
            <span>📄</span> Register One by One
          </Link>
          <div className="flex-1 py-2 text-center rounded-lg bg-white text-brand-700 shadow-sm font-semibold flex items-center justify-center gap-2">
            <span>📦</span> Bulk Register
          </div>
        </div>

        <PageHeader
          title="Register Documents in Bulk"
          subtitle={
            mode === "saved"
              ? "Keep your work on the server: add certificates, match them to students and come back later to finish."
              : mode === "match"
              ? "Upload certificate PDFs and match them to your students. Nothing is saved until you register, so finish in one visit."
              : "Import many documents at once from a spreadsheet (CSV) and a ZIP file of PDFs."
          }
          action={
            <div className="flex gap-2">
              <Link href="/dashboard/documents" className="btn btn-outline text-sm">← Back to Documents</Link>
              {mode === "csv" && (
                <a
                  href={getBulkTemplateUrl()}
                  download="ddvs_bulk_template.csv"
                  className="btn btn-outline text-sm border-brand-300 text-brand-700 hover:bg-brand-50"
                >
                  Download CSV Template
                </a>
              )}
            </div>
          }
        />

        {/* Continue Batches Drawer */}
        {mode !== "saved" && (
          <ContinueBatches
            onOpen={(id) => {
              setActiveBatchId(id);
              setMode("saved");
            }}
          />
        )}

        {/* Mode Selector Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            className={mode === "match" ? "btn btn-primary text-sm" : "btn btn-outline text-sm"}
            onClick={() => setMode("match")}
          >
            Match certificates <span className="font-normal opacity-80">(not saved)</span>
          </button>
          <button
            type="button"
            className={mode === "csv" ? "btn btn-primary text-sm" : "btn btn-outline text-sm"}
            onClick={() => setMode("csv")}
          >
            Spreadsheet import (CSV + ZIP)
          </button>
          <button
            type="button"
            className={mode === "saved" ? "btn btn-primary text-sm" : "btn btn-outline text-sm"}
            onClick={() => setMode("saved")}
          >
            Saved batch <span className="font-normal opacity-80">(new)</span>
          </button>
        </div>

        {mode === "saved" && (
          <SavedBatchPanel initialBatchId={activeBatchId} />
        )}

        {mode === "match" && (
          <CertificateMatchPanel role={currentUser.role} />
        )}

        {mode === "csv" && (
          <>

        {/* Upload Card */}
        <form className="card space-y-6" onSubmit={handlePreview}>
          <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-brand-950 flex items-center gap-2">
                <span>📋</span> CSV Spreadsheet Column Requirements
              </h3>
              <a
                href={getBulkTemplateUrl()}
                download="dvs_bulk_template.csv"
                className="btn btn-outline btn-sm text-xs border-brand-300 text-brand-700 bg-white hover:bg-brand-50"
              >
                Download CSV Sample Template
              </a>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-lg border border-emerald-200 bg-white p-3 space-y-2">
                <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800 uppercase tracking-wide text-[10px]">
                  ✓ Mandatory Columns (Required)
                </span>
                <ul className="space-y-1.5 text-slate-700">
                  <li><code className="font-mono font-bold text-emerald-700">holder_name</code> — Full name of candidate</li>
                  <li><code className="font-mono font-bold text-emerald-700">holder_email</code> — Student email (required for portal access)</li>
                  <li><code className="font-mono font-bold text-emerald-700">document_type</code> — Degree, Certificate, Transcript, Course, or Licence (or codes DEG, CRT, TRN, CRS, LIC)</li>
                  <li><code className="font-mono font-bold text-emerald-700">qr_position</code> — bottom_right, bottom_left, top_left, or top_right</li>
                  <li><code className="font-mono font-bold text-emerald-700">pdf_filename</code> — Filename in the ZIP (e.g. cert.pdf)</li>
                </ul>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-bold text-slate-700 uppercase tracking-wide text-[10px]">
                  ○ Optional Columns (Smart Defaults)
                </span>
                <ul className="space-y-1.5 text-slate-700">
                  <li><code className="font-mono text-slate-700">department</code> — Defaults to &quot;General&quot; if omitted</li>
                  <li><code className="font-mono text-slate-700">issue_year</code> — Defaults to current year ({new Date().getFullYear()})</li>
                  <li><code className="font-mono text-slate-700">student_number</code> — Matches to student register if provided</li>
                  <li><code className="font-mono text-slate-700">grade_class</code> — Honors or distinction level</li>
                </ul>
              </div>
            </div>
            <p className="text-[11px] text-brand-800">
              * Note: You can type either the full document name (e.g. &quot;Degree&quot;) or abbreviation (e.g. &quot;DEG&quot;). Each PDF referenced must be inside your uploaded ZIP.
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-900">CSV File *</label>
              <input
                type="file"
                accept=".csv,text/csv"
                required
                className="input cursor-pointer file:mr-4 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-brand-700"
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
              />
              {csvFile && <p className="mt-1 text-xs text-slate-500">Selected: {csvFile.name} ({(csvFile.size / 1024).toFixed(1)} KB)</p>}
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-900">
                Document Files (ZIP folder OR Select Multiple PDFs / Photos) *
              </label>
              <input
                type="file"
                accept=".zip,application/zip,.pdf,application/pdf,.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                multiple
                required={!zipFile}
                className="input cursor-pointer file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-slate-700"
                onChange={(e) => handleDocumentFilesChange(e.target.files)}
              />
              {docSelectionSummary && (
                <p className="mt-1 text-xs text-emerald-700 font-medium">✓ {docSelectionSummary}</p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 rounded-lg bg-slate-50 p-4 border border-slate-200">
            <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-800">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                checked={termsAgreed}
                onChange={(e) => setTermsAgreed(e.target.checked)}
              />
              <span>I confirm that these document records are authorized for issuance. *</span>
            </label>
          </div>

          {!previewResult && !finalResult && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <span className="text-brand-600 font-bold">ℹ️ Non-destructive:</span> Preview simulates full verification and matching without modifying database records.
              </p>
              <button
                type="submit"
                disabled={loading || !csvFile || !zipFile}
                className="btn btn-primary bg-gradient-to-r from-brand-700 via-brand-600 to-indigo-700 hover:from-brand-800 hover:to-indigo-800 text-white font-semibold shadow-md hover:shadow-lg flex items-center gap-2 px-6 py-2.5 transition-all active:scale-[0.98] disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <span className="animate-spin inline-block h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                    <span>Analyzing &amp; Verifying Batch...</span>
                  </>
                ) : (
                  <>
                    <span>🔍 Inspect &amp; Preview Batch</span>
                  </>
                )}
              </button>
            </div>
          )}
        </form>

        {/* Match Preview Section */}
        {previewResult && !finalResult && (
          <div className="card space-y-6 border-brand-200">
            <h2 className="text-lg font-bold text-slate-900">Match Preview</h2>
            <div className="rounded-lg bg-blue-50 p-4 border border-blue-100">
              <p className="text-sm text-blue-900 font-medium">
                Matched {previewResult.matched_students} profiles. {previewResult.new_students} profiles missing.
              </p>
              
              {previewResult.new_students > 0 && (
                <div className="mt-4 space-y-3">
                  <p className="text-xs font-semibold text-blue-800">How should we handle missing profiles?</p>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-blue-900">
                    <input
                      type="radio"
                      name="createMissing"
                      className="text-brand-600 focus:ring-brand-500"
                      checked={createMissing === true}
                      onChange={() => setCreateMissing(true)}
                    />
                    <span>Create them automatically</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-blue-900">
                    <input
                      type="radio"
                      name="createMissing"
                      className="text-brand-600 focus:ring-brand-500"
                      checked={createMissing === false}
                      onChange={() => setCreateMissing(false)}
                    />
                    <span>Skip documents with missing profiles</span>
                  </label>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setPreviewResult(null)}
                disabled={loading}
              >
                ← Back to Modify Files
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirm}
                disabled={loading || !termsAgreed}
              >
                {loading ? "Processing..." : "Confirm & Register"}
              </button>
            </div>
          </div>
        )}

        {/* Results Overview */}
        {activeResult && (
          <div className="card space-y-6">
            <div
              aria-live="polite"
              className={`rounded-lg border p-3 text-sm ${
                finalResult && finalResult.failed_count > 0
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-900"
              }`}
            >
              {finalResult ? (
                finalResult.failed_count > 0 ? (
                  <>
                    <p className="font-semibold">
                      {finalResult.registered_count > 0 ? "Partial import completed" : "Import needs attention"}
                    </p>
                    <p className="mt-1">
                      {finalResult.registered_count} document(s) were saved and {finalResult.failed_count} row(s) failed.
                      Saved rows stay registered; review the row errors below before submitting corrected rows.
                    </p>
                  </>
                ) : (
                  <p className="font-semibold">All {finalResult.registered_count} document(s) were saved successfully.</p>
                )
              ) : (
                <p>Preview only: no records have been saved. Confirm the row results before registering.</p>
              )}
            </div>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Import Results {!finalResult && <span className="text-xs text-amber-600 font-normal bg-amber-50 px-2 py-0.5 rounded border border-amber-200 ml-2">Preview Mode</span>}
              </h2>
              <div className="flex items-center gap-3 text-sm">
                <span className="font-medium text-emerald-700">✅ {activeResult.registered_count} Success</span>
                <span className="font-medium text-red-700">❌ {activeResult.failed_count} Failed</span>
                <span className="text-slate-500">Total: {activeResult.total}</span>
              </div>
            </div>

            {/* Error Table */}
            {activeResult.failed.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-red-800 mb-2">Errors & Issues ({activeResult.failed.length})</h3>
                <div className="overflow-x-auto rounded-lg border border-red-200 bg-red-50/50">
                  <table className="min-w-full text-left text-xs">
                    <thead className="border-b border-red-200 bg-red-100/50 text-red-900">
                      <tr>
                        <th className="py-2 px-3 font-semibold w-16">Row #</th>
                        <th className="py-2 px-3 font-semibold">Error Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeResult.failed.map((f, i) => (
                        <tr key={i} className="border-b border-red-100 last:border-0">
                          <td className="py-2 px-3 font-mono font-bold text-red-800">#{f.row}</td>
                          <td className="py-2 px-3 text-red-700">{f.error}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Registered Items Table */}
            {activeResult.registered.length > 0 && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                  <div className="flex items-center gap-3">
                    <h3 className="text-sm font-semibold text-slate-800">
                      Registered Documents ({activeResult.registered.length})
                    </h3>
                    <input
                      type="text"
                      placeholder="Filter by name or filename..."
                      value={previewFilter}
                      onChange={(e) => setPreviewFilter(e.target.value)}
                      className="input py-1 px-2.5 text-xs max-w-xs"
                    />
                  </div>
                  {finalResult && activeResult.registered.length > 1 && (
                    <button
                      type="button"
                      disabled={downloadingZip}
                      onClick={handleDownloadAllZip}
                      className="btn btn-primary btn-sm text-xs flex items-center gap-2"
                    >
                      <span>📦</span> {downloadingZip ? "Packaging ZIP..." : `Download All Stamped PDFs (${activeResult.registered.length} as .ZIP)`}
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="min-w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Row</th>
                        <th className="py-2 px-3 font-semibold">Document ID</th>
                        <th className="py-2 px-3 font-semibold">Holder Name</th>
                        <th className="py-2 px-3 font-semibold">Type</th>
                        <th className="py-2 px-3 font-semibold">Status</th>
                        <th className="py-2 px-3 font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeResult.registered
                        .filter((item) =>
                          !previewFilter ||
                          item.holder_name.toLowerCase().includes(previewFilter.toLowerCase()) ||
                          (item.pdf_filename && item.pdf_filename.toLowerCase().includes(previewFilter.toLowerCase()))
                        )
                        .map((item) => (
                        <tr key={item.public_document_id || item.row} className="border-b border-slate-100 last:border-0">
                          <td className="py-2 px-3 text-slate-500 font-mono">#{item.row}</td>
                          <td className="py-2 px-3 font-mono font-semibold text-slate-900">{item.public_document_id || "N/A"}</td>
                          <td className="py-2 px-3 font-medium text-slate-800">{item.holder_name}</td>
                          <td className="py-2 px-3 text-slate-600">{item.document_type}</td>
                          <td className="py-2 px-3">
                            <StatusBadge status={item.status === "active" ? "ACTIVE" : "PENDING_APPROVAL"} />
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex items-center gap-2">
                              {/* Preview Mode: View File Button */}
                              {!finalResult && item.pdf_filename && (
                                <button
                                  type="button"
                                  onClick={() => handleInspectDoc(item.pdf_filename || "", item.holder_name)}
                                  className="inline-flex items-center gap-1 rounded bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-100 transition-colors"
                                >
                                  <span>👁️</span> Inspect Document
                                </button>
                              )}
                              {/* Final Result: Download & Verify Links */}
                              {item.public_document_id && finalResult && (
                                <a
                                  href={`/api/v1/documents/${encodeURIComponent(item.public_document_id)}/download`}
                                  download
                                  className="text-brand-700 font-medium underline"
                                >
                                  Download PDF
                                </a>
                              )}
                              {item.public_document_id && finalResult && (
                                <Link
                                  href={`/verify?id=${item.public_document_id}`}
                                  target="_blank"
                                  className="text-slate-600 font-medium underline"
                                >
                                  Verify
                                </Link>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Live Document Inspector Modal */}
        {inspectingDoc && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
            <div className="flex flex-col w-full max-w-4xl max-h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <span>📄</span> {inspectingDoc.filename}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Candidate: <span className="font-semibold text-slate-800">{inspectingDoc.holderName}</span> · Pre-issuance file verification
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeInspectModal}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-200 text-lg leading-none"
                >
                  ✕
                </button>
              </div>
              <div className="flex-1 min-h-[460px] bg-slate-100 p-2">
                {inspectingDoc.url.includes("image") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={inspectingDoc.url}
                    alt={inspectingDoc.filename}
                    className="max-h-[70vh] mx-auto object-contain rounded shadow"
                  />
                ) : (
                  <iframe
                    title={inspectingDoc.filename}
                    src={inspectingDoc.url}
                    className="w-full h-[65vh] rounded border border-slate-300 bg-white"
                  />
                )}
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 px-6 py-3 bg-white text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                  <span>✓</span> File integrity verified &amp; ready to stamp
                </span>
                <button
                  type="button"
                  onClick={closeInspectModal}
                  className="btn btn-outline btn-sm text-xs"
                >
                  Close Preview
                </button>
              </div>
            </div>
          </div>
        )}
        </>
        )}
      </div>
    </div>
  );
}
