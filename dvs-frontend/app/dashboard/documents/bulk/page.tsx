"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import StatusBadge from "@/components/StatusBadge";
import { bulkRegisterDocuments, getBulkTemplateUrl, type BulkResult } from "@/lib/services/documents";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { canRegisterDocuments } from "@/lib/services/auth";
import { showToast } from "@/lib/toast";

export default function BulkDocumentIssuancePage() {
  const { user: currentUser } = useDashboardAuth();
  const accessDenied = !canRegisterDocuments(currentUser.role);

  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [previewResult, setPreviewResult] = useState<BulkResult | null>(null);
  const [finalResult, setFinalResult] = useState<BulkResult | null>(null);
  
  // Options for Match Preview
  const [createMissing, setCreateMissing] = useState(true);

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
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          title="Bulk Document Issuance"
          subtitle="Import multiple documents or certificates using a CSV spreadsheet and a ZIP containing the matching PDFs."
          action={
            <div className="flex gap-2">
              <Link href="/dashboard/documents" className="btn btn-outline text-sm">← Back to Documents</Link>
              <a
                href={getBulkTemplateUrl()}
                download="ddvs_bulk_template.csv"
                className="btn btn-outline text-sm border-brand-300 text-brand-700 hover:bg-brand-50"
              >
                📥 Download CSV Template
              </a>
            </div>
          }
        />

        {/* Upload Card */}
        <form className="card space-y-6" onSubmit={handlePreview}>
          <div className="rounded-lg border border-brand-200 bg-brand-50/50 p-4">
            <h3 className="text-sm font-semibold text-brand-900">Import Instructions</h3>
            <ul className="mt-2 list-disc pl-5 text-xs text-brand-800 space-y-1">
              <li>Upload a CSV file containing columns: <code className="font-mono bg-brand-100 px-1 rounded">holder_name, document_type, department, issue_year, grade_class, student_number, pdf_filename</code>.</li>
              <li>Include one PDF per CSV row in a single <code className="font-mono bg-brand-100 px-1 rounded">.zip</code> archive. Each filename must match that row&apos;s <code className="font-mono bg-brand-100 px-1 rounded">pdf_filename</code> value.</li>
              <li>You can check <strong>Dry Run</strong> first to validate your data without saving records.</li>
            </ul>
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
              <label className="mb-1 block text-sm font-medium text-slate-900">PDF ZIP Archive *</label>
              <input
                type="file"
                accept=".zip,application/zip"
                required
                className="input cursor-pointer file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-slate-700"
                onChange={(e) => setZipFile(e.target.files?.[0] || null)}
              />
              {zipFile && <p className="mt-1 text-xs text-slate-500">Selected: {zipFile.name} ({(zipFile.size / 1024 / 1024).toFixed(1)} MB)</p>}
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
            <div className="flex justify-end gap-3">
              <SubmitButton
                label="Preview Import"
                loadingLabel="Processing..."
                isLoading={loading}
              />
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
                Cancel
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
                <h3 className="text-sm font-semibold text-slate-800 mb-2">Registered Documents ({activeResult.registered.length})</h3>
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
                      {activeResult.registered.map((item) => (
                        <tr key={item.public_document_id || item.row} className="border-b border-slate-100 last:border-0">
                          <td className="py-2 px-3 text-slate-500 font-mono">#{item.row}</td>
                          <td className="py-2 px-3 font-mono font-semibold text-slate-900">{item.public_document_id || "N/A"}</td>
                          <td className="py-2 px-3 font-medium text-slate-800">{item.holder_name}</td>
                          <td className="py-2 px-3 text-slate-600">{item.document_type}</td>
                          <td className="py-2 px-3">
                            <StatusBadge status={item.status === "active" ? "ACTIVE" : "PENDING_APPROVAL"} />
                          </td>
                          <td className="py-2 px-3">
                            {item.public_document_id && finalResult && (
                              <Link
                                href={`/verify?id=${item.public_document_id}`}
                                target="_blank"
                                className="text-brand-700 font-medium underline"
                              >
                                Verify Link
                              </Link>
                            )}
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
      </div>
    </div>
  );
}
