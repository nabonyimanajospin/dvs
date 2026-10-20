"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import SubmitButton from "@/components/form/SubmitButton";
import TemplateUpgradeNotice from "@/components/dashboard/templates/TemplateUpgradeNotice";
import { ApiError, apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { showToast } from "@/lib/toast";

type RowError = { row: number; error: string };

/** Which rows of the CSV did not become documents, and why. Row 1 is the first row under the headings. */
function FailedRows({ errors }: { errors?: RowError[] }) {
  if (!errors || errors.length === 0) return null;
  return (
    <section className="mx-auto mt-6 max-w-2xl text-left" aria-labelledby="failed-rows-heading">
      <h4 id="failed-rows-heading" className="text-sm font-semibold text-slate-900">
        Rows that were not created ({errors.length})
      </h4>
      <p className="mt-1 text-xs text-slate-500">Fix these rows in your CSV and upload them again. Row 1 is the first row under the headings.</p>
      <ul className="mt-2 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white text-sm">
        {errors.map((item) => (
          <li key={`${item.row}-${item.error}`} className="flex gap-3 px-3 py-2">
            <span className="w-14 shrink-0 font-mono text-xs font-semibold text-slate-700">Row {item.row}</span>
            <span className="text-slate-700">{item.error}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function TemplateGeneratePage() {
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const [template, setTemplate] = useState<any>(null);
  const [loadingTemplate, setLoadingTemplate] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [planDenied, setPlanDenied] = useState(false);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<any>(null);
  const [jobPollError, setJobPollError] = useState<string | null>(null);
  const [qrPosition, setQrPosition] = useState<string>("bottom_right");

  useEffect(() => {
    async function init() {
      try {
        const res = await apiFetchWithAuth<any>(`/templates/${id}`);
        if (res.success) {
          setTemplate(res.data);
        } else {
          setLoadError("Failed to load template.");
        }
      } catch (error) {
        if (error instanceof ApiError && (error.status === 402 || error.status === 403)) setPlanDenied(true);
        else setLoadError(error instanceof Error ? error.message : "Unable to load this template.");
      } finally {
        setLoadingTemplate(false);
      }
    }
    init();
  }, [id]);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (jobId && (!jobStatus || jobStatus.status === "processing")) {
      interval = setInterval(async () => {
        try {
          const res = await apiFetchWithAuth<any>(`/templates/jobs/${jobId}`);
          if (res.success) {
            setJobStatus(res.data);
            setJobPollError(null);
            if (res.data.status !== "processing") {
              clearInterval(interval);
            }
          }
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) {
            setJobStatus({ status: "failed", error: "This generation job is no longer available." });
            return;
          }
          setJobPollError(error instanceof Error ? error.message : "Unable to check generation progress.");
        }
      }, 2000);
    }
    return () => clearInterval(interval);
  }, [jobId, jobStatus]);

  async function handleStartJob(e: React.FormEvent) {
    e.preventDefault();
    if (!csvFile) {
      showToast("Please select a CSV file", "error");
      return;
    }

    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("file", csvFile);
      formData.append("qr_position", qrPosition);

      const result = await apiFetchWithAuth<ApiEnvelope<{ job_id: string }>>(`/templates/${id}/generate`, {
        method: "POST",
        body: formData,
      });
      setJobId(result.data.job_id);
      setJobStatus(null);
      setJobPollError(null);
      showToast("Bulk generation started", "success");
    } catch (error) {
      if (error instanceof ApiError && (error.status === 402 || error.status === 403)) setPlanDenied(true);
      else showToast(error instanceof Error ? error.message : "Failed to start generation.", "error");
    } finally {
      setLoading(false);
    }
  }

  if (planDenied) return <TemplateUpgradeNotice />;
  if (loadingTemplate) {
    return (
      <div className="container-page py-8" role="status" aria-label="Loading template">
        <CardSkeleton />
      </div>
    );
  }
  if (!template) return <div className="container-page py-8" role="alert">{loadError || "Template not found."}</div>;

  return (
    <div className="container-page">
      <PageHeader 
        title={`Bulk Generate: ${template.name}`} 
        subtitle="Upload a CSV with student details to generate documents in bulk."
      />

      <div className="mt-8 max-w-xl">
        {!jobId ? (
          <form onSubmit={handleStartJob} className="card space-y-6">
            <div className="bg-blue-50 text-blue-800 p-4 rounded-lg border border-blue-200 text-sm">
              <h3 className="font-bold mb-2">Required CSV Columns:</h3>
              <ul className="list-disc pl-5">
                {template.fields?.map((f: any) => (
                  <li key={f.name}>{f.name}</li>
                ))}
                <li>holder_name (or student_name)</li>
                <li>document_type (optional, defaults to template name)</li>
                <li>department (optional)</li>
                <li>issue_year (optional, defaults to current year)</li>
              </ul>
            </div>
            
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-800">CSV Data File *</label>
              <input
                type="file"
                accept=".csv"
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                className="block w-full cursor-pointer text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-700 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-brand-800"
                required
              />
              <p className="mt-2 text-xs text-slate-500">CSV must be UTF-8, no larger than 10 MB, and contain at most 2,000 data rows.</p>
            </div>
            
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-800">QR Code Placement</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: "bottom_right", label: "Bottom Right" },
                  { id: "bottom_left", label: "Bottom Left" },
                  { id: "top_right", label: "Top Right" },
                  { id: "top_left", label: "Top Left" },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setQrPosition(p.id)}
                    className={`py-2 px-3 rounded-lg text-sm font-medium border text-center transition-all ${
                      qrPosition === p.id
                        ? "border-brand-600 bg-brand-50 text-brand-800 ring-1 ring-brand-500"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">This applies to all documents generated from this batch.</p>
            </div>

            <div className="pt-4 border-t border-slate-100 flex justify-end gap-3">
              <button type="button" onClick={() => router.back()} className="btn btn-outline" disabled={loading}>Cancel</button>
              <SubmitButton label="Start Generation" loadingLabel="Starting..." isLoading={loading} />
            </div>
          </form>
        ) : (
          <div className="card text-center py-12 space-y-4">
            {(!jobStatus || jobStatus.status === "processing") ? (
              <>
                <div className="mx-auto w-12 h-12 border-4 border-brand-200 border-t-brand-600 rounded-full animate-spin"></div>
                <h3 className="text-xl font-bold text-slate-800">Processing Documents...</h3>
                <p className="text-slate-500">Please wait while documents are being generated and registered.</p>
                {jobPollError && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">{jobPollError} The job may still be running; we will keep checking.</p>}
              </>
            ) : jobStatus.status === "interrupted" ? (
              <>
                <div className="mx-auto w-16 h-16 bg-amber-100 text-amber-700 rounded-full flex items-center justify-center text-3xl">!</div>
                <h3 className="text-xl font-bold text-slate-800">Generation stopped</h3>
                <p className="text-slate-600">{jobStatus.error || "The batch stopped before every row finished. Documents already created are saved."}</p>
                <div className="flex justify-center gap-6 mt-4">
                  <div className="text-center">
                    <p className="text-3xl font-bold text-green-600">{jobStatus.success ?? 0}</p>
                    <p className="text-sm font-medium text-slate-500 uppercase tracking-[0.06em]">Saved</p>
                  </div>
                  <div className="text-center">
                    <p className="text-3xl font-bold text-red-600">{jobStatus.failed ?? 0}</p>
                    <p className="text-sm font-medium text-slate-500 uppercase tracking-[0.06em]">Failed</p>
                  </div>
                </div>
                <FailedRows errors={jobStatus.row_errors} />
                <div className="mt-8">
                  <button onClick={() => { setJobId(null); setJobStatus(null); }} className="btn btn-outline">Run the remaining rows</button>
                </div>
              </>
            ) : jobStatus.status === "completed" ? (
              <>
                <div className="mx-auto w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center text-3xl">✓</div>
                <h3 className="text-xl font-bold text-slate-800">Generation Complete</h3>
                <div className="flex justify-center gap-6 mt-4">
                  <div className="text-center">
                    <p className="text-3xl font-bold text-green-600">{jobStatus.success}</p>
                    <p className="text-sm font-medium text-slate-500 uppercase tracking-[0.06em]">Successful</p>
                  </div>
                  <div className="text-center">
                    <p className="text-3xl font-bold text-red-600">{jobStatus.failed}</p>
                    <p className="text-sm font-medium text-slate-500 uppercase tracking-[0.06em]">Failed</p>
                  </div>
                </div>
                <FailedRows errors={jobStatus.row_errors} />
                <div className="mt-8">
                  <button onClick={() => router.push("/dashboard/documents")} className="btn btn-primary">View Documents</button>
                </div>
              </>
            ) : (
              <>
                <div className="mx-auto w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center text-3xl">!</div>
                <h3 className="text-xl font-bold text-red-800">Job Failed</h3>
                <p className="text-red-600">{jobStatus.error || "An unknown error occurred."}</p>
                <div className="mt-8">
                  <button onClick={() => setJobId(null)} className="btn btn-outline">Try Again</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
