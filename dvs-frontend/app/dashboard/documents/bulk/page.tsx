"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { getAccessToken } from "@/lib/auth";
import { canRegisterDocuments, resolveCurrentUser } from "@/lib/services/auth";
import { bulkRegisterDocuments, getBulkTemplateUrl, type BulkResult } from "@/lib/services/documents";

const DOCUMENT_TYPES = ["DEG", "TRN", "CRS", "LIC", "CRT"];

type ManualRow = {
  id: number;
  holder_name: string;
  document_type: string;
  department: string;
  issue_year: string;
  grade_class: string;
};

export default function BulkRegisterPage() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"csv" | "manual">("csv");
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [manualRows, setManualRows] = useState<ManualRow[]>([
    { id: 1, holder_name: "", document_type: "DEG", department: "", issue_year: "", grade_class: "" },
  ]);

  useEffect(() => {
    async function check() {
      if (!getAccessToken()) { router.replace("/login"); return; }
      const user = await resolveCurrentUser();
      if (!user) { router.replace("/login"); return; }
      if (!canRegisterDocuments(user.role)) { setAccessDenied(true); }
      setAuthReady(true);
    }
    void check();
  }, [router]);

  function addRow() {
    setManualRows((prev) => [
      ...prev,
      { id: Date.now(), holder_name: "", document_type: "DEG", department: "", issue_year: "", grade_class: "" },
    ]);
  }

  function removeRow(id: number) {
    setManualRows((prev) => prev.filter((r) => r.id !== id));
  }

  function updateRow(id: number, field: keyof ManualRow, value: string) {
    setManualRows((prev) => prev.map((r) => r.id === id ? { ...r, [field]: value } : r));
  }

  async function handleCsvUpload() {
    const file = fileRef.current?.files?.[0];
    if (!file) { setError("Please select a CSV file."); return; }
    setLoading(true); setError(null); setResult(null);
    try {
      setResult(await bulkRegisterDocuments(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleManualSubmit() {
    const currentYear = new Date().getFullYear();
    const errors: string[] = [];

    manualRows.forEach((r, i) => {
      const rowNum = i + 1;
      if (!r.holder_name.trim()) errors.push(`Row ${rowNum}: Holder name is required.`);
      if (!r.department.trim()) errors.push(`Row ${rowNum}: Department is required.`);
      if (!r.issue_year.trim()) {
        errors.push(`Row ${rowNum}: Issue year is required.`);
      } else {
        const y = parseInt(r.issue_year);
        if (isNaN(y)) errors.push(`Row ${rowNum}: Issue year must be a number.`);
        else if (y < 1980) errors.push(`Row ${rowNum}: Issue year cannot be before 1980.`);
        else if (y > currentYear) errors.push(`Row ${rowNum}: Issue year cannot be in the future.`);
      }
    });

    if (errors.length > 0) { setError(errors.join(" ")); return; }

    const valid = manualRows.filter((r) => r.holder_name.trim() && r.department.trim() && r.issue_year.trim());
    if (valid.length === 0) { setError("Please fill at least one complete row."); return; }

    const csvContent = [
      "holder_name,document_type,department,issue_year,grade_class",
      ...valid.map((r) => [
        `"${r.holder_name.replace(/"/g, '""')}"`,
        r.document_type,
        `"${r.department.replace(/"/g, '""')}"`,
        r.issue_year,
        `"${(r.grade_class || "").replace(/"/g, '""')}"`,
      ].join(",")),
    ].join("\n");

    const file = new File([csvContent], "manual.csv", { type: "text/csv" });
    setLoading(true); setError(null); setResult(null);
    try {
      setResult(await bulkRegisterDocuments(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setLoading(false);
    }
  }

  if (!authReady) return <div className="container-page"><p className="text-slate-500 text-sm">Loading...</p></div>;

  if (accessDenied) return (
    <div className="container-page">
      <div className="card mx-auto max-w-md text-center">
        <p className="text-red-700 text-sm">You do not have permission to register documents.</p>
        <Link href="/dashboard" className="btn btn-outline mt-4">Back</Link>
      </div>
    </div>
  );

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-5xl">
        <PageHeader
          title="Bulk Register Documents"
          subtitle="Register multiple documents at once — upload a CSV file or fill the table manually."
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/dashboard/documents" className="btn btn-outline">Back to Documents</Link>
          <Link href="/dashboard/documents/new" className="btn btn-outline">Register One by One</Link>
          <a href={getBulkTemplateUrl()} className="btn btn-outline" download>
            ⬇ Download CSV Template
          </a>
        </div>

        {/* Mode toggle */}
        <div className="mt-6 flex gap-2">
          <button
            type="button"
            className={`btn ${mode === "csv" ? "btn-primary" : "btn-outline"}`}
            onClick={() => setMode("csv")}
          >
            Upload CSV File
          </button>
          <button
            type="button"
            className={`btn ${mode === "manual" ? "btn-primary" : "btn-outline"}`}
            onClick={() => setMode("manual")}
          >
            Fill Table Manually
          </button>
        </div>

        {/* CSV Upload */}
        {mode === "csv" && (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-slate-500">
              Download the template above, fill it, then upload it here.
              Required columns: <code className="bg-slate-100 px-1 rounded">holder_name</code>,{" "}
              <code className="bg-slate-100 px-1 rounded">document_type</code>,{" "}
              <code className="bg-slate-100 px-1 rounded">department</code>,{" "}
              <code className="bg-slate-100 px-1 rounded">issue_year</code>.
            </p>

            {/* Clickable upload area */}
            <label
              htmlFor="csv-file-input"
              className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-brand-300 rounded-xl bg-brand-50 cursor-pointer hover:bg-brand-100 transition-colors"
            >
              <span className="text-3xl mb-1">📂</span>
              <span className="text-sm font-medium text-brand-700">
                {selectedFileName || "Click to select a CSV file"}
              </span>
              <span className="text-xs text-slate-400 mt-1">Only .csv files accepted</span>
            </label>
            <input
              id="csv-file-input"
              ref={fileRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => { setError(null); setSelectedFileName(e.target.files?.[0]?.name || null); }}
            />

            <button
              type="button"
              className="btn btn-primary"
              onClick={handleCsvUpload}
              disabled={loading}
            >
              {loading ? "Registering..." : "Upload and Register"}
            </button>
          </div>
        )}

        {/* Manual Table */}
        {mode === "manual" && (
          <div className="mt-6 space-y-4">
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr>
                    <th>Holder Name *</th>
                    <th>Type *</th>
                    <th>Department *</th>
                    <th>Year *</th>
                    <th>Grade (optional)</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {manualRows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <input
                          className="input text-sm"
                          placeholder="Full name"
                          value={row.holder_name}
                          onChange={(e) => updateRow(row.id, "holder_name", e.target.value)}
                        />
                      </td>
                      <td>
                        <select
                          className="input text-sm"
                          value={row.document_type}
                          onChange={(e) => updateRow(row.id, "document_type", e.target.value)}
                        >
                          {DOCUMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </td>
                      <td>
                        <input
                          className="input text-sm"
                          placeholder="Department"
                          value={row.department}
                          onChange={(e) => updateRow(row.id, "department", e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          className="input text-sm"
                          placeholder="2026"
                          type="number"
                          value={row.issue_year}
                          onChange={(e) => updateRow(row.id, "issue_year", e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          className="input text-sm"
                          placeholder="e.g. First Class"
                          value={row.grade_class}
                          onChange={(e) => updateRow(row.id, "grade_class", e.target.value)}
                        />
                      </td>
                      <td>
                        {manualRows.length > 1 && (
                          <button
                            type="button"
                            className="text-red-500 hover:text-red-700 text-xs px-2"
                            onClick={() => removeRow(row.id)}
                          >
                            ✕
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-3">
              <button type="button" className="btn btn-outline text-sm" onClick={addRow}>
                + Add Row
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleManualSubmit}
                disabled={loading}
              >
                {loading ? "Registering..." : `Register ${manualRows.filter(r => r.holder_name.trim()).length} Document(s)`}
              </button>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            ❌ {error}
          </div>
        )}

        {/* Results */}
        {result && (
          <div className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
                <p className="text-2xl font-bold text-slate-800">{result.total}</p>
                <p className="text-xs text-slate-500 mt-1">Total Rows</p>
              </div>
              <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-center">
                <p className="text-2xl font-bold text-green-800">{result.registered_count}</p>
                <p className="text-xs text-green-600 mt-1">Registered Successfully</p>
              </div>
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
                <p className="text-2xl font-bold text-red-800">{result.failed_count}</p>
                <p className="text-xs text-red-600 mt-1">Failed</p>
              </div>
            </div>

            {result.registered.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-green-800 mb-2">✅ Registered Documents</h3>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Holder Name</th>
                        <th>Type</th>
                        <th>Department</th>
                        <th>Year</th>
                        <th>Grade</th>
                        <th>Document ID</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.registered.map((r) => (
                        <tr key={r.public_document_id}>
                          <td className="text-slate-400">{r.row}</td>
                          <td className="font-medium">{r.holder_name}</td>
                          <td>{r.document_type}</td>
                          <td>{r.department}</td>
                          <td>{r.issue_year}</td>
                          <td>{r.grade_class || <span className="text-slate-400">—</span>}</td>
                          <td className="font-mono text-xs">{r.public_document_id}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {result.failed.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-red-800 mb-2">❌ Failed Rows</h3>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.failed.map((f, i) => (
                        <tr key={i}>
                          <td className="text-slate-400">{f.row}</td>
                          <td className="text-red-700">{f.error}</td>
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
