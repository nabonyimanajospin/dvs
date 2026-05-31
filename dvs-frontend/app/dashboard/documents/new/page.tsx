"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import FormMessage from "@/components/form/FormMessage";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { getAccessToken } from "@/lib/auth";
import { BACKEND_ORIGIN } from "@/lib/api";
import { canRegisterDocuments, resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import { registerDocument } from "@/lib/services/documents";

const DOCUMENT_TYPES = [
  { value: "DEG", label: "Degree" },
  { value: "TRN", label: "Training" },
  { value: "CRS", label: "Course" },
  { value: "LIC", label: "License" },
  { value: "CRT", label: "Certificate" },
];

type RegisteredDoc = {
  publicId: string;
  qrUrl: string;
  stampedPdfUrl?: string;
  holderName: string;
  documentType: string;
  department: string;
  issueYear: string;
  gradeClass: string;
};

export default function RegisterDocumentPage() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [authResolved, setAuthResolved] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [registeredDoc, setRegisteredDoc] = useState<RegisteredDoc | null>(null);

  useEffect(() => {
    async function checkAccess() {
      if (!getAccessToken()) { router.replace("/login"); return; }
      const user = await resolveCurrentUser();
      if (!user) { router.replace("/login"); return; }
      setCurrentUser(user);
      setAccessDenied(!canRegisterDocuments(user.role));
      setAuthResolved(true);
    }
    void checkAccess();
  }, [router]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setRegisteredDoc(null);

    const form = new FormData(e.currentTarget);
    const holderName   = (form.get("holder_name") as string).trim();
    const documentType = (form.get("document_type") as string).trim();
    const department   = (form.get("department") as string).trim();
    const issueYear    = form.get("issue_year") as string;
    const gradeClass   = form.get("grade_class") as string;

    // Frontend validation
    if (!documentType) {
      setError("Please select a document type.");
      return;
    }
    if (!issueYear || issueYear.trim() === "") {
      setError("Issue year is required.");
      return;
    }
    const yearNum = parseInt(issueYear);
    if (isNaN(yearNum)) {
      setError("Issue year must be a valid number.");
      return;
    }
    if (yearNum < 1980) {
      setError("Issue year cannot be before 1980.");
      return;
    }
    const currentYear = new Date().getFullYear();
    if (yearNum > currentYear) {
      setError(`Issue year cannot be in the future. Current year is ${currentYear}.`);
      return;
    }
    if (!holderName) {
      setError("Holder full name is required.");
      return;
    }
    if (!department) {
      setError("Department or program is required.");
      return;
    }

    setLoading(true);
    try {
      const payload = await registerDocument(form);
      setRegisteredDoc({
        publicId: payload.public_document_id,
        qrUrl: payload.qr_public_url || "",
        stampedPdfUrl: payload.stamped_pdf_url,
        holderName,
        documentType,
        department,
        issueYear,
        gradeClass,
      });
      formRef.current?.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setLoading(false);
    }
  }

  if (!authResolved) return (
    <div className="container-page">
      <p className="text-sm text-slate-400">Checking access...</p>
    </div>
  );

  if (accessDenied) return (
    <div className="container-page">
      <div className="card mx-auto max-w-md text-center">
        <p className="text-red-700 text-sm">
          Your role <strong>{currentUser?.role.replace("_", " ")}</strong> cannot register documents.
        </p>
        <Link href="/dashboard" className="btn btn-outline mt-4">Back to Dashboard</Link>
      </div>
    </div>
  );

  return (
    <div className="container-page">
      <div className="mx-auto max-w-2xl space-y-6">

        {/* Registration form */}
        {!registeredDoc && (
          <div className="card">
            <PageHeader
              title="Register Document"
              subtitle="Fill the form — DVS will generate a secure Document ID and QR code instantly."
            />
            <form ref={formRef} className="mt-5 grid gap-4" onSubmit={onSubmit}>
              <TextField label="Holder Full Name" name="holder_name" placeholder="e.g. Jean Pierre Habimana" required />
              <div>
                <label className="mb-1 block text-sm font-medium">Document Type</label>
                <select className="input" name="document_type" required defaultValue="">
                  <option value="" disabled>Select document type</option>
                  {DOCUMENT_TYPES.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </select>
              </div>
              <TextField label="Department or Program" name="department" placeholder="e.g. Computer Science" required />
              <TextField label="Issue Year" name="issue_year" type="number" placeholder="e.g. 2026" min={1980} max={new Date().getFullYear()} required />
              <TextField
                label="Grade or Class (Optional)"
                name="grade_class"
                placeholder="e.g. First Class Honors — leave blank if not applicable"
              />
              <div>
                <label className="mb-1 block text-sm font-medium">Source PDF (Optional)</label>
                <input type="file" name="source_file" accept="application/pdf" className="block w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-semibold file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 cursor-pointer" />
                <p className="mt-1 text-xs text-slate-400">
                  Uploading the PDF enables file integrity hashing for stronger verification.
                </p>
              </div>
              {error && <FormMessage message={error} variant="error" />}
              <SubmitButton label="Register and Generate ID" loadingLabel="Registering..." isLoading={loading} />
            </form>
          </div>
        )}

        {/* Result card */}
        {registeredDoc && (
          <div className="card">
            <div className="flex items-start justify-between gap-4">
              {/* Left — document info */}
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-2xl">✅</span>
                  <h2 className="text-xl font-bold text-green-800">Document Registered</h2>
                </div>

                <div className="space-y-1 text-sm">
                  <div className="flex gap-2">
                    <span className="w-32 font-medium text-slate-500">Document ID</span>
                    <span className="font-mono font-bold text-slate-800">{registeredDoc.publicId}</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-32 font-medium text-slate-500">Holder Name</span>
                    <span className="text-slate-800">{registeredDoc.holderName}</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-32 font-medium text-slate-500">Type</span>
                    <span className="text-slate-800">{registeredDoc.documentType}</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-32 font-medium text-slate-500">Department</span>
                    <span className="text-slate-800">{registeredDoc.department}</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="w-32 font-medium text-slate-500">Year</span>
                    <span className="text-slate-800">{registeredDoc.issueYear}</span>
                  </div>
                  {registeredDoc.gradeClass && (
                    <div className="flex gap-2">
                      <span className="w-32 font-medium text-slate-500">Grade</span>
                      <span className="text-slate-800">{registeredDoc.gradeClass}</span>
                    </div>
                  )}
                </div>

                <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-700">
                  Print or attach the QR code to the certificate. Anyone can scan it to verify instantly.
                </div>

                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="btn btn-primary text-sm"
                    onClick={() => setRegisteredDoc(null)}
                  >
                    Register Another
                  </button>
                  <Link href="/dashboard/documents" className="btn btn-outline text-sm">
                    View All Documents
                  </Link>
                  <Link
                    href={`/verify/${registeredDoc.publicId}`}
                    target="_blank"
                    className="btn btn-outline text-sm"
                  >
                    Test Verification
                  </Link>
                  {registeredDoc.stampedPdfUrl && (
                    <a
                      href={`${BACKEND_ORIGIN}${registeredDoc.stampedPdfUrl}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-primary text-sm"
                      download
                    >
                      ⬇ Download Stamped PDF
                    </a>
                  )}
                </div>
              </div>

              {/* Right — QR code */}
              {registeredDoc.qrUrl && (
                <div className="shrink-0 text-center">
                  <p className="text-xs font-medium text-slate-500 mb-2">QR Code</p>
                  <img
                    src={`${BACKEND_ORIGIN}${registeredDoc.qrUrl}`}
                    alt="QR Code"
                    className="h-36 w-36 rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
                  />
                  <a
                    href={`${BACKEND_ORIGIN}${registeredDoc.qrUrl}`}
                    download={`${registeredDoc.publicId}-qr.png`}
                    className="mt-2 inline-block text-xs text-brand-700 underline"
                  >
                    ⬇ Download QR
                  </a>
                </div>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
