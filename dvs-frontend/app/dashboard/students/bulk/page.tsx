"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { canRegisterDocuments } from "@/lib/services/auth";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import {
  bulkImportStudents,
  getStudentBulkTemplateUrl,
  type BulkStudentResult,
} from "@/lib/services/students";
import { showToast } from "@/lib/toast";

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
  a.download = "ddvs_student_import_errors.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export default function BulkImportStudentsPage() {
  const fileRef = useRef<HTMLInputElement>(null);
  const { user: currentUser } = useDashboardAuth();
  const accessDenied = !canRegisterDocuments(currentUser.role);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BulkStudentResult | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);

  async function handleUpload() {
    const file = fileRef.current?.files?.[0];
    if (!file) { showToast("Please select a CSV file.", "error"); return; }
    setLoading(true);
    setResult(null);
    try {
      const res = await bulkImportStudents(file);
      setResult(res);
      if (res.failed.length === 0) {
        showToast(`Import complete: ${res.created_students} students created, ${res.records_added} records added.`, "success");
      } else {
        showToast(`Import finished with ${res.failed.length} error(s). Check the report below.`, "error");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Import failed", "error");
    } finally {
      setLoading(false);
    }
  }

  if (accessDenied) return (
    <div className="container-page">
      <div className="card mx-auto max-w-md text-center">
        <p className="text-red-700 text-sm">You do not have permission to import students.</p>
        <Link href="/dashboard" className="btn btn-outline mt-4">Back</Link>
      </div>
    </div>
  );

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-4xl space-y-6">
        <PageHeader
          title="Bulk Import Students"
          subtitle="Import hundreds of students and their academic records in one CSV file."
        />

        <div className="flex flex-wrap gap-3">
          <Link href="/dashboard/students" className="btn btn-outline">Back to Students</Link>
          <a href={getStudentBulkTemplateUrl()} className="btn btn-outline" download>
            ⬇ Download CSV Template
          </a>
        </div>

        {/* How it works */}
        <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-800 space-y-2">
          <p className="font-semibold">How this works</p>
          <ul className="list-disc pl-5 space-y-1 text-blue-700">
            <li>Download the template and fill it. Each row is one student + one course record.</li>
            <li>If a student has 5 courses, repeat their student number and name on 5 rows — one per course.</li>
            <li>If a student has no courses yet, one row with their info is enough (leave course columns blank).</li>
            <li>Students already registered will not be duplicated — their profile gets updated if fields were blank.</li>
            <li>Duplicate course records for the same student and academic year are skipped automatically.</li>
          </ul>
          <p className="font-semibold mt-2">Required columns: <code className="bg-blue-100 px-1 rounded">student_number</code>, <code className="bg-blue-100 px-1 rounded">full_name</code></p>
          <p>Optional: <code className="bg-blue-100 px-1 rounded">program</code>, <code className="bg-blue-100 px-1 rounded">department</code>, <code className="bg-blue-100 px-1 rounded">level</code>, <code className="bg-blue-100 px-1 rounded">enrollment_year</code> (1900–{new Date().getFullYear() + 1}), <code className="bg-blue-100 px-1 rounded">graduation_year</code>, <code className="bg-blue-100 px-1 rounded">course_code</code>, <code className="bg-blue-100 px-1 rounded">course_name</code>, <code className="bg-blue-100 px-1 rounded">credits</code>, <code className="bg-blue-100 px-1 rounded">grade</code>, <code className="bg-blue-100 px-1 rounded">score</code>, <code className="bg-blue-100 px-1 rounded">semester</code>, <code className="bg-blue-100 px-1 rounded">academic_year</code></p>
        </div>

        {/* Upload area */}
        <div className="space-y-4">
          <label
            htmlFor="student-csv-input"
            className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-brand-300 rounded-xl bg-brand-50 cursor-pointer hover:bg-brand-100 transition-colors"
          >
            
            <span className="text-sm font-medium text-brand-700">
              {selectedFileName || "Click to select a CSV file"}
            </span>
            <span className="text-xs text-slate-400 mt-1">Only .csv files accepted</span>
          </label>
          <input
            id="student-csv-input"
            ref={fileRef}
            type="file"
            accept=".csv"
            className="hidden"
            onChange={(e) => setSelectedFileName(e.target.files?.[0]?.name || null)}
          />

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleUpload}
            disabled={loading}
          >
            {loading ? "Importing..." : "Import Students and Records"}
          </button>
        </div>

        {/* Results */}
        {result && (
          <div className="space-y-4">
            {/* Summary cards */}
            <div className="grid gap-4 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
                <p className="text-2xl font-bold text-slate-800">{result.total}</p>
                <p className="text-xs text-slate-500 mt-1">Total Rows</p>
              </div>
              <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-center">
                <p className="text-2xl font-bold text-green-800">{result.created_students}</p>
                <p className="text-xs text-green-600 mt-1">Students Created</p>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-center">
                <p className="text-2xl font-bold text-blue-800">{result.updated_students}</p>
                <p className="text-xs text-blue-600 mt-1">Students Updated</p>
              </div>
              <div className="rounded-xl border border-purple-200 bg-purple-50 p-4 text-center">
                <p className="text-2xl font-bold text-purple-800">{result.records_added}</p>
                <p className="text-xs text-purple-600 mt-1">Course Records Added</p>
              </div>
            </div>

            {result.failed.length === 0 && (
              <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800 font-medium">
                Import completed successfully with no errors.
              </div>
            )}

            {result.failed.length > 0 && (
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-red-800">
                    {result.failed.length} row(s) failed
                  </h3>
                  <button
                    type="button"
                    className="btn btn-outline text-xs"
                    onClick={() => downloadFailedRowsCsv(result.failed)}
                  >
                    Download error report (CSV)
                  </button>
                </div>
                <div className="overflow-x-auto rounded-lg border border-red-200">
                  <table className="min-w-full text-sm">
                    <thead className="bg-red-50 text-red-700">
                      <tr>
                        <th className="px-4 py-2 text-left font-medium">Row</th>
                        <th className="px-4 py-2 text-left font-medium">Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.failed.map((f, i) => (
                        <tr key={i} className="border-t border-red-100">
                          <td className="px-4 py-2 text-slate-500">{f.row}</td>
                          <td className="px-4 py-2 text-red-700">{f.error}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Fix the errors in your CSV file and re-upload. Successfully processed rows are already saved.
                </p>
              </div>
            )}

            <div className="flex gap-3">
              <Link href="/dashboard/students" className="btn btn-primary">
                View All Students
              </Link>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => { setResult(null); setSelectedFileName(null); if (fileRef.current) fileRef.current.value = ""; }}
              >
                Import Another File
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
