"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { getAccessToken } from "@/lib/auth";
import { BACKEND_ORIGIN } from "@/lib/api";
import { canRegisterDocuments, resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import { registerDocument } from "@/lib/services/documents";
import { listStudents, type StudentListItem } from "@/lib/services/students";
import { getInstitutionSettings, type InstitutionSettings } from "@/lib/services/institutions";
import { showToast } from "@/lib/toast";

const DOCUMENT_TYPES = [
  { value: "DEG", label: "Degree" },
  { value: "TRN", label: "Training" },
  { value: "CRS", label: "Course" },
  { value: "LIC", label: "License" },
  { value: "CRT", label: "Certificate" },
];

const EVIDENCE_TYPES = [
  { value: "full_transcript", label: "Full Transcript" },
  { value: "training_record", label: "Training Record" },
  { value: "completion", label: "Completion" },
  { value: "attendance", label: "Attendance" },
  { value: "membership", label: "Membership" },
  { value: "clearance", label: "Clearance" },
  { value: "none", label: "None (Simple Certificate)" },
];

// Metadata fields shown per evidence type
const METADATA_FIELDS: Record<string, { key: string; label: string; required?: boolean }[]> = {
  training_record: [
    { key: "duration", label: "Duration (e.g. 3 months)" },
    { key: "sessions", label: "Number of Sessions" },
    { key: "assessor_name", label: "Assessor / Trainer Name" },
  ],
  completion: [
    { key: "duration", label: "Duration (e.g. 6 weeks)" },
    { key: "assessor_name", label: "Assessor / Trainer Name" },
  ],
  attendance: [
    { key: "event_name", label: "Event Name", required: true },
    { key: "event_date", label: "Event Date (YYYY-MM-DD)", required: true },
    { key: "attendance_duration", label: "Attendance Duration (e.g. 2 days)" },
    { key: "confirmation_method", label: "Confirmation Method (e.g. Sign-in sheet)" },
    { key: "reference_number", label: "Attendee Reference Number" },
  ],
  membership: [
    { key: "membership_type", label: "Membership Type", required: true },
    { key: "valid_from", label: "Valid From (YYYY-MM-DD)", required: true },
    { key: "valid_until", label: "Valid Until (YYYY-MM-DD)", required: true },
  ],
  clearance: [
    { key: "issue_date", label: "Issue Date (YYYY-MM-DD)", required: true },
    { key: "clearance_type", label: "Clearance Type" },
    { key: "valid_until", label: "Valid Until (YYYY-MM-DD)" },
  ],
};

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
  const [instSettings, setInstSettings] = useState<InstitutionSettings | null>(null);
  const [registeredDoc, setRegisteredDoc] = useState<RegisteredDoc | null>(null);
  const [expiryMode, setExpiryMode] = useState<"never" | "date" | "duration">("never");
  const [expiryDate, setExpiryDate] = useState("");
  const [expiryDuration, setExpiryDuration] = useState("1");
  const [customIdPanelOpen, setCustomIdPanelOpen] = useState(false);
  const [customIdTermsChecked, setCustomIdTermsChecked] = useState(false);
  const [customIdAgreed, setCustomIdAgreed] = useState(false);
  const [customDocumentId, setCustomDocumentId] = useState("");
  const [customIdAgreedAt, setCustomIdAgreedAt] = useState<string | null>(null);
  const [students, setStudents] = useState<StudentListItem[]>([]);
  const [linkedStudentId, setLinkedStudentId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [evidenceType, setEvidenceType] = useState("full_transcript");
  const [metadataValues, setMetadataValues] = useState<Record<string, string>>({});

  useEffect(() => {
    async function checkAccess() {
      if (!getAccessToken()) { router.replace("/login"); return; }
      const user = await resolveCurrentUser();
      if (!user) { router.replace("/login"); return; }
      setCurrentUser(user);
      setAccessDenied(!canRegisterDocuments(user.role));
      setAuthResolved(true);
      try {
        const [list, s] = await Promise.all([
          listStudents(),
          getInstitutionSettings().catch(() => null),
        ]);
        setStudents(list);
        if (s) {
          setInstSettings(s);
          setEvidenceType(s.default_evidence_type || "full_transcript");
        }
      } catch {
        // Non-critical
      }
    }
    void checkAccess();
  }, [router]);

  useEffect(() => {
    if (error) showToast(error, "error");
  }, [error]);

  function handleEvidenceTypeChange(val: string) {
    setEvidenceType(val);
    setMetadataValues({});
  }

  function handleMetaChange(key: string, value: string) {
    setMetadataValues((prev) => ({ ...prev, [key]: value }));
  }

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

    if (!documentType) { setError("Please select a document type."); return; }
    if (!issueYear || issueYear.trim() === "") { setError("Issue year is required."); return; }
    const yearNum = parseInt(issueYear);
    if (isNaN(yearNum)) { setError("Issue year must be a valid number."); return; }
    if (yearNum < 1980) { setError("Issue year cannot be before 1980."); return; }
    const currentYear = new Date().getFullYear();
    if (yearNum > currentYear) { setError(`Issue year cannot be in the future. Current year is ${currentYear}.`); return; }
    if (!holderName) { setError("Holder full name is required."); return; }
    if (!department) { setError("Department or program is required."); return; }

    // Validate required metadata fields
    const fields = METADATA_FIELDS[evidenceType] || [];
    for (const f of fields) {
      if (f.required && !metadataValues[f.key]?.trim()) {
        setError(`"${f.label}" is required for evidence type "${evidenceType}".`);
        return;
      }
    }

    if (customIdAgreed) {
      const customId = customDocumentId.trim();
      if (!customId) { setError("Custom Document ID is required after choosing custom ID mode."); return; }
      if (customId.length < 3 || customId.length > 80) { setError("Custom Document ID must be between 3 and 80 characters."); return; }
      if (!/^[A-Za-z0-9\-_/]+$/.test(customId)) { setError("Custom Document ID may contain only letters, numbers, hyphens, underscores, or slashes."); return; }
      form.set("custom_document_id", customId);
      form.set("custom_id_agreed_at", customIdAgreedAt || new Date().toISOString());
    }

    if (expiryMode === "date" && expiryDate) {
      form.set("expires_at", new Date(expiryDate).toISOString());
    } else if (expiryMode === "duration") {
      const years = parseInt(expiryDuration);
      if (!isNaN(years) && years > 0) {
        const d = new Date();
        d.setFullYear(d.getFullYear() + years);
        form.set("expires_at", d.toISOString());
      }
    }

    if (linkedStudentId) form.set("student_id", linkedStudentId);

    // Attach evidence type
    form.set("evidence_type", evidenceType);

    // Build and attach metadata JSON
    const meta: Record<string, string> = {};
    for (const f of fields) {
      const v = metadataValues[f.key]?.trim();
      if (v) meta[f.key] = v;
    }
    if (Object.keys(meta).length > 0) {
      form.set("document_metadata", JSON.stringify(meta));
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
      showToast("Document registered successfully.", "success");
      formRef.current?.reset();
      resetCustomIdChoice();
      setLinkedStudentId("");
      setStudentSearch("");
      setMetadataValues({});
      if (instSettings) setEvidenceType(instSettings.default_evidence_type || "full_transcript");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setLoading(false);
    }
  }

  function confirmCustomIdTerms() {
    setCustomIdAgreed(true);
    setCustomIdPanelOpen(false);
    setCustomIdAgreedAt(new Date().toISOString());
  }

  function resetCustomIdChoice() {
    setCustomIdPanelOpen(false);
    setCustomIdTermsChecked(false);
    setCustomIdAgreed(false);
    setCustomDocumentId("");
    setCustomIdAgreedAt(null);
  }

  const holderLabel = instSettings?.holder_label || "Holder";
  const metaFields = METADATA_FIELDS[evidenceType] || [];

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

        {!registeredDoc && (
          <div className="card">
            <PageHeader
              title="Register Document"
              subtitle="Fill the form — DVS will generate a secure Document ID and QR code instantly."
            />
            <form ref={formRef} className="mt-5 grid gap-4" onSubmit={onSubmit}>
              <TextField label={`${holderLabel} Full Name`} name="holder_name" placeholder={`e.g. Jean Pierre Habimana`} required />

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

              {/* Evidence Type */}
              <div>
                <label className="mb-1 block text-sm font-medium">Evidence Type</label>
                <select
                  className="input"
                  value={evidenceType}
                  onChange={(e) => handleEvidenceTypeChange(e.target.value)}
                >
                  {EVIDENCE_TYPES.map((et) => (
                    <option key={et.value} value={et.value}>{et.label}</option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-slate-400">
                  Controls what evidence appears on the public verification page.
                </p>
              </div>

              {/* Dynamic Metadata Fields */}
              {metaFields.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Evidence Details
                  </p>
                  {metaFields.map((f) => (
                    <div key={f.key}>
                      <label className="mb-1 block text-sm font-medium">
                        {f.label}
                        {f.required && <span className="ml-1 text-red-500">*</span>}
                      </label>
                      <input
                        className="input"
                        value={metadataValues[f.key] || ""}
                        onChange={(e) => handleMetaChange(f.key, e.target.value)}
                        placeholder={f.key.includes("date") ? "YYYY-MM-DD" : ""}
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Expiry date */}
              <div>
                <label className="mb-1 block text-sm font-medium">Document Validity</label>
                <div className="flex flex-wrap gap-2 mb-2">
                  {(["never", "date", "duration"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setExpiryMode(mode)}
                      className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${
                        expiryMode === mode
                          ? "bg-brand-600 text-white border-brand-600"
                          : "bg-white text-slate-600 border-slate-300 hover:border-brand-400"
                      }`}
                    >
                      {mode === "never" ? "Never expires" : mode === "date" ? "Specific date" : "After a duration"}
                    </button>
                  ))}
                </div>
                {expiryMode === "date" && (
                  <input type="date" className="input" value={expiryDate} min={new Date().toISOString().split("T")[0]} onChange={(e) => setExpiryDate(e.target.value)} />
                )}
                {expiryMode === "duration" && (
                  <select className="input w-auto" value={expiryDuration} onChange={(e) => setExpiryDuration(e.target.value)}>
                    {[1, 2, 3, 5, 10].map((y) => (
                      <option key={y} value={y}>{y} year{y > 1 ? "s" : ""} from today</option>
                    ))}
                  </select>
                )}
                {expiryMode === "never" && (
                  <p className="text-xs text-slate-400">This document will remain valid indefinitely.</p>
                )}
              </div>

              {/* Custom Document ID */}
              <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-800">
                {!customIdPanelOpen && !customIdAgreed && (
                  <>
                    <p className="font-semibold">DVS will automatically generate a secure Document ID for this record.</p>
                    <p className="mt-1 text-blue-700">This is the recommended option for most institutions.</p>
                    <button type="button" className="mt-3 text-sm font-semibold text-brand-700 underline" onClick={() => setCustomIdPanelOpen(true)}>
                      Need your own Document ID? Click here
                    </button>
                  </>
                )}
                {customIdPanelOpen && !customIdAgreed && (
                  <div className="space-y-3">
                    <h3 className="font-semibold text-slate-900">Custom Document ID - Please Read Before Continuing</h3>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
                      <li>Your custom ID will be permanent and cannot be changed after registration.</li>
                      <li>It must be unique across the entire DVS platform.</li>
                      <li>Allowed characters: letters, numbers, hyphens (-), underscores (_), slashes (/).</li>
                      <li>Minimum 3 characters, maximum 80 characters.</li>
                      <li>Your agreement is recorded with a timestamp for audit purposes.</li>
                    </ul>
                    <label className="flex items-start gap-2 text-sm text-slate-700">
                      <input type="checkbox" className="mt-1" checked={customIdTermsChecked} onChange={(e) => setCustomIdTermsChecked(e.target.checked)} />
                      <span>I have read and understand these terms.</span>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="btn btn-primary text-sm" disabled={!customIdTermsChecked} onClick={confirmCustomIdTerms}>
                        Continue with Custom ID
                      </button>
                      <button type="button" className="btn btn-outline text-sm" onClick={resetCustomIdChoice}>
                        Keep DVS auto-generated ID
                      </button>
                    </div>
                  </div>
                )}
                {customIdAgreed && (
                  <div>
                    <TextField label="Your Custom Document ID" value={customDocumentId} onChange={setCustomDocumentId} placeholder="e.g. AUCA/2026/CS/001" required />
                    <p className="mt-1 text-xs text-blue-700">This ID is permanent and publicly visible on the verification page.</p>
                    <button type="button" className="mt-3 text-xs font-semibold text-brand-700 underline" onClick={resetCustomIdChoice}>
                      Cancel, use DVS auto-generated ID instead
                    </button>
                  </div>
                )}
              </div>

              {/* Link to student */}
              <div>
                <label className="mb-1 block text-sm font-medium">Link to Registered {holderLabel} (Optional)</label>
                <input className="input mb-2" placeholder={`Search by name or ${holderLabel.toLowerCase()} number...`} value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} />
                <select className="input" value={linkedStudentId} onChange={(e) => setLinkedStudentId(e.target.value)}>
                  <option value="">— No link (standalone document) —</option>
                  {students
                    .filter((s) => !studentSearch.trim() || s.full_name.toLowerCase().includes(studentSearch.toLowerCase()) || s.student_number.toLowerCase().includes(studentSearch.toLowerCase()))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} — {s.student_number}{s.program ? ` (${s.program})` : ""}
                      </option>
                    ))}
                </select>
                <p className="mt-1 text-xs text-slate-400">
                  Linking enables full participant info and academic records on the verification page.
                </p>
              </div>

              <TextField label="Grade or Class (Optional)" name="grade_class" placeholder="e.g. First Class Honors — leave blank if not applicable" />

              <div>
                <label className="mb-1 block text-sm font-medium">Source PDF (Optional)</label>
                <input type="file" name="source_file" accept="application/pdf" className="block w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-semibold file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 cursor-pointer" />
                <p className="mt-1 text-xs text-slate-400">Uploading the PDF enables file integrity hashing for stronger verification.</p>
              </div>

              <SubmitButton label="Register and Generate ID" loadingLabel="Registering..." isLoading={loading} />
            </form>
          </div>
        )}

        {/* Result card */}
        {registeredDoc && (
          <div className="card">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-2xl">✅</span>
                  <h2 className="text-xl font-bold text-green-800">Document Registered</h2>
                </div>
                <div className="space-y-1 text-sm">
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">Document ID</span><span className="font-mono font-bold text-slate-800">{registeredDoc.publicId}</span></div>
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">{holderLabel}</span><span className="text-slate-800">{registeredDoc.holderName}</span></div>
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">Type</span><span className="text-slate-800">{registeredDoc.documentType}</span></div>
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">Department</span><span className="text-slate-800">{registeredDoc.department}</span></div>
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">Year</span><span className="text-slate-800">{registeredDoc.issueYear}</span></div>
                  {registeredDoc.gradeClass && (
                    <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">Grade</span><span className="text-slate-800">{registeredDoc.gradeClass}</span></div>
                  )}
                </div>
                <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-700">
                  Print or attach the QR code to the certificate. Anyone can scan it to verify instantly.
                </div>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button type="button" className="btn btn-primary text-sm" onClick={() => setRegisteredDoc(null)}>Register Another</button>
                  <Link href="/dashboard/documents" className="btn btn-outline text-sm">View All Documents</Link>
                  <Link href={`/verify/${encodeURIComponent(registeredDoc.publicId)}`} target="_blank" className="btn btn-outline text-sm">Test Verification</Link>
                  {registeredDoc.stampedPdfUrl && (
                    <a href={`${BACKEND_ORIGIN}${registeredDoc.stampedPdfUrl}`} target="_blank" rel="noreferrer" className="btn btn-primary text-sm" download>⬇ Download Stamped PDF</a>
                  )}
                </div>
              </div>
              {registeredDoc.qrUrl && (
                <div className="shrink-0 text-center">
                  <p className="text-xs font-medium text-slate-500 mb-2">QR Code</p>
                  <img src={`${BACKEND_ORIGIN}${registeredDoc.qrUrl}`} alt="QR Code" className="h-36 w-36 rounded-xl border border-slate-200 bg-white p-2 shadow-sm" />
                  <a href={`${BACKEND_ORIGIN}${registeredDoc.qrUrl}`} download={`${registeredDoc.publicId}-qr.png`} className="mt-2 inline-block text-xs text-brand-700 underline">⬇ Download QR</a>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { getAccessToken } from "@/lib/auth";
import { BACKEND_ORIGIN } from "@/lib/api";
import { canRegisterDocuments, resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import { registerDocument } from "@/lib/services/documents";
import { listStudents, type StudentListItem } from "@/lib/services/students";
import { showToast } from "@/lib/toast";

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
  const [expiryMode, setExpiryMode] = useState<"never" | "date" | "duration">("never");
  const [expiryDate, setExpiryDate] = useState("");
  const [expiryDuration, setExpiryDuration] = useState("1");
  const [customIdPanelOpen, setCustomIdPanelOpen] = useState(false);
  const [customIdTermsChecked, setCustomIdTermsChecked] = useState(false);
  const [customIdAgreed, setCustomIdAgreed] = useState(false);
  const [customDocumentId, setCustomDocumentId] = useState("");
  const [customIdAgreedAt, setCustomIdAgreedAt] = useState<string | null>(null);
  const [students, setStudents] = useState<StudentListItem[]>([]);
  const [linkedStudentId, setLinkedStudentId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");

  useEffect(() => {
    async function checkAccess() {
      if (!getAccessToken()) { router.replace("/login"); return; }
      const user = await resolveCurrentUser();
      if (!user) { router.replace("/login"); return; }
      setCurrentUser(user);
      setAccessDenied(!canRegisterDocuments(user.role));
      setAuthResolved(true);
      // Pre-load students for linking
      try {
        const list = await listStudents();
        setStudents(list);
      } catch {
        // Non-critical — form still works without student list
      }
    }
    void checkAccess();
  }, [router]);

  useEffect(() => {
    if (error) showToast(error, "error");
  }, [error]);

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
    if (customIdAgreed) {
      const customId = customDocumentId.trim();
      if (!customId) {
        setError("Custom Document ID is required after choosing custom ID mode.");
        return;
      }
      if (customId.length < 3 || customId.length > 80) {
        setError("Custom Document ID must be between 3 and 80 characters.");
        return;
      }
      if (!/^[A-Za-z0-9\-_/]+$/.test(customId)) {
        setError("Custom Document ID may contain only letters, numbers, hyphens, underscores, or slashes.");
        return;
      }
      form.set("custom_document_id", customId);
      form.set("custom_id_agreed_at", customIdAgreedAt || new Date().toISOString());
    }

    // Expiry date
    if (expiryMode === "date" && expiryDate) {
      form.set("expires_at", new Date(expiryDate).toISOString());
    } else if (expiryMode === "duration") {
      const years = parseInt(expiryDuration);
      if (!isNaN(years) && years > 0) {
        const d = new Date();
        d.setFullYear(d.getFullYear() + years);
        form.set("expires_at", d.toISOString());
      }
    }

    // Attach linked student if selected
    if (linkedStudentId) form.set("student_id", linkedStudentId);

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
      showToast("Document registered successfully.", "success");
      formRef.current?.reset();
      resetCustomIdChoice();
      setLinkedStudentId("");
      setStudentSearch("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setLoading(false);
    }
  }

  function confirmCustomIdTerms() {
    setCustomIdAgreed(true);
    setCustomIdPanelOpen(false);
    setCustomIdAgreedAt(new Date().toISOString());
  }

  function resetCustomIdChoice() {
    setCustomIdPanelOpen(false);
    setCustomIdTermsChecked(false);
    setCustomIdAgreed(false);
    setCustomDocumentId("");
    setCustomIdAgreedAt(null);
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

              {/* Expiry date */}
              <div>
                <label className="mb-1 block text-sm font-medium">Document Validity</label>
                <div className="flex flex-wrap gap-2 mb-2">
                  {(["never", "date", "duration"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setExpiryMode(mode)}
                      className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${
                        expiryMode === mode
                          ? "bg-brand-600 text-white border-brand-600"
                          : "bg-white text-slate-600 border-slate-300 hover:border-brand-400"
                      }`}
                    >
                      {mode === "never" ? "Never expires" : mode === "date" ? "Specific date" : "After a duration"}
                    </button>
                  ))}
                </div>
                {expiryMode === "date" && (
                  <input
                    type="date"
                    className="input"
                    value={expiryDate}
                    min={new Date().toISOString().split("T")[0]}
                    onChange={(e) => setExpiryDate(e.target.value)}
                  />
                )}
                {expiryMode === "duration" && (
                  <div className="flex items-center gap-2">
                    <select
                      className="input w-auto"
                      value={expiryDuration}
                      onChange={(e) => setExpiryDuration(e.target.value)}
                    >
                      {[1, 2, 3, 5, 10].map((y) => (
                        <option key={y} value={y}>{y} year{y > 1 ? "s" : ""} from today</option>
                      ))}
                    </select>
                  </div>
                )}
                {expiryMode === "never" && (
                  <p className="text-xs text-slate-400">This document will remain valid indefinitely.</p>
                )}
              </div>
              <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-800">
                {!customIdPanelOpen && !customIdAgreed && (
                  <>
                    <p className="font-semibold">DVS will automatically generate a secure Document ID for this record.</p>
                    <p className="mt-1 text-blue-700">This is the recommended option for most institutions.</p>
                    <button
                      type="button"
                      className="mt-3 text-sm font-semibold text-brand-700 underline"
                      onClick={() => setCustomIdPanelOpen(true)}
                    >
                      Need your own Document ID? Click here
                    </button>
                  </>
                )}

                {customIdPanelOpen && !customIdAgreed && (
                  <div className="space-y-3">
                    <div>
                      <h3 className="font-semibold text-slate-900">Custom Document ID - Please Read Before Continuing</h3>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
                        <li>Your custom ID will be permanent. It cannot be changed after registration.</li>
                        <li>It must be unique across the entire DVS platform.</li>
                        <li>Allowed characters: letters, numbers, hyphens (-), underscores (_), and slashes (/).</li>
                        <li>Minimum 3 characters, maximum 80 characters.</li>
                        <li>You are responsible for the accuracy and uniqueness of the ID you provide.</li>
                        <li>Your agreement is recorded with a timestamp for audit purposes.</li>
                      </ul>
                    </div>
                    <label className="flex items-start gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={customIdTermsChecked}
                        onChange={(event) => setCustomIdTermsChecked(event.target.checked)}
                      />
                      <span>I have read and understand these terms.</span>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn btn-primary text-sm"
                        disabled={!customIdTermsChecked}
                        onClick={confirmCustomIdTerms}
                      >
                        Continue with Custom ID
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline text-sm"
                        onClick={resetCustomIdChoice}
                      >
                        Keep DVS auto-generated ID
                      </button>
                    </div>
                  </div>
                )}

                {customIdAgreed && (
                  <div>
                    <TextField
                      label="Your Custom Document ID"
                      value={customDocumentId}
                      onChange={setCustomDocumentId}
                      placeholder="e.g. AUCA/2026/CS/001"
                      required
                    />
                    <p className="mt-1 text-xs text-blue-700">
                      This ID is permanent and will be publicly visible on the verification page.
                    </p>
                    <button
                      type="button"
                      className="mt-3 text-xs font-semibold text-brand-700 underline"
                      onClick={resetCustomIdChoice}
                    >
                      Cancel, use DVS auto-generated ID instead
                    </button>
                  </div>
                )}
              </div>
              {/* Link to student */}
              <div>
                <label className="mb-1 block text-sm font-medium">Link to Registered Student (Optional)</label>
                <input
                  className="input mb-2"
                  placeholder="Search by name or student number..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                />
                <select
                  className="input"
                  value={linkedStudentId}
                  onChange={(e) => setLinkedStudentId(e.target.value)}
                >
                  <option value="">— No student link (standalone document) —</option>
                  {students
                    .filter((s) =>
                      !studentSearch.trim() ||
                      s.full_name.toLowerCase().includes(studentSearch.toLowerCase()) ||
                      s.student_number.toLowerCase().includes(studentSearch.toLowerCase())
                    )
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} — {s.student_number}{s.program ? ` (${s.program})` : ""}
                      </option>
                    ))}
                </select>
                <p className="mt-1 text-xs text-slate-400">
                  Linking a student enables full student info and academic records to appear on the verification page.
                </p>
              </div>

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
                    href={`/verify/${encodeURIComponent(registeredDoc.publicId)}`}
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
