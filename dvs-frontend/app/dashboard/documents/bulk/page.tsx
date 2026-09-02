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
  const [dryRun, setDryRun] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);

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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!csvFile) {
      showToast("Please select a CSV file to import.", "error");
      return;
    }
    if (!termsAgreed) {
      showToast("You must confirm terms agreement before bulk registering documents.", "error");
      return;
    }

    setLoading(true);
    setResult(null);
    try {
      // Create empty file if no zip selected
      const zipToUpload = zipFile || new File([], "empty.zip", { type: "application/zip" });
      const res = await bulkRegisterDocuments(csvFile, zipToUpload, termsAgreed, dryRun);
      setResult(res);
      if (dryRun) {
        showToast(`Dry run completed: ${res.registered_count} valid, ${res.failed_count} errors.`, "info");
      } else {
        showToast(`Bulk registration complete: ${res.registered_count} created successfully.`, "success");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Bulk import failed.", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="container-page">
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          title="Bulk Document Issuance"
          subtitle="Import multiple documents or certificates at once using a CSV spreadsheet and optional ZIP of PDFs."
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
        <form className="card space-y-6" onSubmit={handleSubmit}>
          <div className="rounded-lg border border-brand-200 bg-brand-50/50 p-4">
            <h3 className="text-sm font-semibold text-brand-900">Import Instructions</h3>
            <ul className="mt-2 list-disc pl-5 text-xs text-brand-800 space-y-1">
              <li>Upload a CSV file containing columns: <code className="font-mono bg-brand-100 px-1 rounded">holder_name, document_type, department, issue_year, grade_class, student_number, pdf_filename</code>.</li>
              <li>If attaching PDFs, zip all PDF files into a single <code className="font-mono bg-brand-100 px-1 rounded">.zip</code> archive and ensure filenames match the <code className="font-mono bg-brand-100 px-1 rounded">pdf_filename</code> column.</li>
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
              <label className="mb-1 block text-sm font-medium text-slate-900">PDF ZIP Archive (Optional)</label>
              <input
                type="file"
                accept=".zip,application/zip"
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

            <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-700">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
              />
              <span>Dry Run (Validate only, do not save)</span>
            </label>
          </div>

          <div className="flex justify-end gap-3">
            <SubmitButton
              label={dryRun ? "Validate CSV Data" : "Start Bulk Registration"}
              loadingLabel="Processing..."
              isLoading={loading}
            />
          </div>
        </form>

        {/* Results Overview */}
        {result && (
          <div className="card space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Import Results {dryRun && <span className="text-xs text-amber-600 font-normal bg-amber-50 px-2 py-0.5 rounded border border-amber-200 ml-2">Dry Run Mode</span>}
              </h2>
              <div className="flex items-center gap-3 text-sm">
                <span className="font-medium text-emerald-700">✅ {result.registered_count} Success</span>
                <span className="font-medium text-red-700">❌ {result.failed_count} Failed</span>
                <span className="text-slate-500">Total: {result.total}</span>
              </div>
            </div>

            {/* Error Table */}
            {result.failed.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-red-800 mb-2">Errors & Issues ({result.failed.length})</h3>
                <div className="overflow-x-auto rounded-lg border border-red-200 bg-red-50/50">
                  <table className="min-w-full text-left text-xs">
                    <thead className="border-b border-red-200 bg-red-100/50 text-red-900">
                      <tr>
                        <th className="py-2 px-3 font-semibold w-16">Row #</th>
                        <th className="py-2 px-3 font-semibold">Error Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.failed.map((f, i) => (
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
            {result.registered.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-800 mb-2">Registered Documents ({result.registered.length})</h3>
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
                      {result.registered.map((item) => (
                        <tr key={item.public_document_id || item.row} className="border-b border-slate-100 last:border-0">
                          <td className="py-2 px-3 text-slate-500 font-mono">#{item.row}</td>
                          <td className="py-2 px-3 font-mono font-semibold text-slate-900">{item.public_document_id || "N/A"}</td>
                          <td className="py-2 px-3 font-medium text-slate-800">{item.holder_name}</td>
                          <td className="py-2 px-3 text-slate-600">{item.document_type}</td>
                          <td className="py-2 px-3">
                            <StatusBadge status={item.status === "active" ? "VERIFIED" : "PENDING_APPROVAL"} />
                          </td>
                          <td className="py-2 px-3">
                            {item.public_document_id && (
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
