"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import { resolveApiBase, resolveBackendOrigin } from "@/lib/api";
import { canRegisterDocuments } from "@/lib/services/auth";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { registerDocument } from "@/lib/services/documents";
import { listStudentPage, getStudent, registerStudent, type StudentListItem } from "@/lib/services/students";
import { getInstitutionSettings, type InstitutionSettings } from "@/lib/services/institutions";
import { showToast } from "@/lib/toast";

const DOCUMENT_TYPES = [
  { value: "DEG", label: "Degree (DEG) — Bachelor, Master, PhD" },
  { value: "CRT", label: "Certificate (CRT) — Completion, Achievement, Diploma" },
  { value: "TRN", label: "Academic Transcript (TRN) — Official Grade Record" },
  { value: "CRS", label: "Course Certificate (CRS) — Short Course / Workshop" },
  { value: "LIC", label: "Professional Licence (LIC) — Board Accreditation" },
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
  status?: string;
  hasSourceFile?: boolean;
  qrPosition?: string;
};

function RegisterDocumentWizardPage() {
  const searchParams = useSearchParams();
  const { user: currentUser } = useDashboardAuth();
  const queryStudentId = searchParams.get("studentId");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const accessDenied = !canRegisterDocuments(currentUser.role);
  const [instSettings, setInstSettings] = useState<InstitutionSettings | null>(null);
  const [registeredDoc, setRegisteredDoc] = useState<RegisteredDoc | null>(null);
  const [students, setStudents] = useState<StudentListItem[]>([]);
  const [studentTotal, setStudentTotal] = useState(0);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<StudentListItem | null>(null);

  // Wizard State
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Student/Holder Details
  const [holderMode, setHolderMode] = useState<"existing" | "new" | "unlinked">("existing");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");

  const [newStudent, setNewStudent] = useState({
    student_number: "",
    full_name: "",
    email: "",
    department: "",
  });

  const [unlinkedHolder, setUnlinkedHolder] = useState({
    full_name: "",
    email: "",
  });

  // Step 2: Document Details
  const [docDetails, setDocDetails] = useState({
    document_type: "",
    department: "",
    issue_year: String(new Date().getFullYear()),
    grade_class: "",
  });

  // Advanced Document Options
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [evidenceType, setEvidenceType] = useState("full_transcript");
  const [metadataValues, setMetadataValues] = useState<Record<string, string>>({});
  const [expiryMode, setExpiryMode] = useState<"never" | "date" | "duration">("never");
  const [expiryDate, setExpiryDate] = useState("");
  const [expiryDuration, setExpiryDuration] = useState("1");
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [qrPosition, setQrPosition] = useState<string>("bottom_right");

  // Custom ID State
  const [customIdPanelOpen, setCustomIdPanelOpen] = useState(false);
  const [customIdTermsChecked, setCustomIdTermsChecked] = useState(false);
  const [customIdAgreed, setCustomIdAgreed] = useState(false);
  const [customDocumentId, setCustomDocumentId] = useState("");
  const [customIdAgreedAt, setCustomIdAgreedAt] = useState<string | null>(null);

  const planSlug = currentUser?.plan_slug ?? null;

  useEffect(() => {
    async function loadSettings() {
      try {
        const s = await getInstitutionSettings().catch(() => null);
        if (s) {
          setInstSettings(s);
          setEvidenceType(s.default_evidence_type || "full_transcript");
          if (s.default_qr_position) {
            setQrPosition(s.default_qr_position);
          }
        }
      } catch {
        // Non-critical
      }
    }
    void loadSettings();
  }, []);

  // Server-side student search (debounced) — finds beyond the first page
  useEffect(() => {
    if (holderMode !== "existing") return;
    let cancelled = false;
    const handle = setTimeout(async () => {
      setStudentsLoading(true);
      try {
        const page = await listStudentPage({
          search: studentSearch.trim() || undefined,
          limit: 40,
          offset: 0,
        });
        if (cancelled) return;
        setStudents(page.items);
        setStudentTotal(page.total);
      } catch {
        if (!cancelled) showToast("Could not search students.", "error");
      } finally {
        if (!cancelled) setStudentsLoading(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [studentSearch, holderMode]);

  // Deep-link from student profile: /documents/new?studentId=…
  useEffect(() => {
    if (!queryStudentId) return;
    let cancelled = false;
    void (async () => {
      try {
        const s = await getStudent(queryStudentId);
        if (cancelled) return;
        const item: StudentListItem = {
          id: s.id,
          student_number: s.student_number,
          full_name: s.full_name,
          program: s.program,
          department: s.department,
          level: s.level,
          enrollment_year: s.enrollment_year,
          graduation_year: s.graduation_year,
          created_at: s.created_at,
        };
        setSelectedStudent(item);
        setSelectedStudentId(s.id);
        setHolderMode("existing");
        setStudentSearch(s.full_name);
        setDocDetails((prev) => ({
          ...prev,
          department: s.department || prev.department,
        }));
        setStep(2);
      } catch {
        // Student may be missing; leave wizard on step 1
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [queryStudentId]);

  useEffect(() => {
    if (error) showToast(error, "error");
  }, [error]);

  function selectExistingStudent(s: StudentListItem) {
    setSelectedStudent(s);
    setSelectedStudentId(s.id);
  }

  function handleMetaChange(key: string, value: string) {
    setMetadataValues((prev) => ({ ...prev, [key]: value }));
  }

  function handleSourceFileChange(file: File | null) {
    if (!file) {
      setSourceFile(null);
      return;
    }
    const looksLikePdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!looksLikePdf) {
      setSourceFile(null);
      setError("Please upload a PDF certificate or document.");
      return;
    }
    setError(null);
    setSourceFile(file);
  }

  function handleNextToStep2() {
    setError(null);
    if (holderMode === "existing") {
      if (!selectedStudentId || !selectedStudent) {
        setError("Please select a student.");
        return;
      }
      setDocDetails((prev) => ({
        ...prev,
        department: selectedStudent.department || prev.department,
      }));
    } else if (holderMode === "new") {
      if (!newStudent.full_name.trim()) { setError("Student full name is required."); return; }
      if (!newStudent.student_number.trim()) { setError("Student number is required."); return; }
      if (newStudent.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newStudent.email)) { setError("Invalid email format."); return; }
      setDocDetails((prev) => ({ ...prev, department: newStudent.department || prev.department }));
    } else {
      if (!unlinkedHolder.full_name.trim()) { setError("Holder name is required."); return; }
      if (unlinkedHolder.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(unlinkedHolder.email)) { setError("Invalid email format."); return; }
    }
    setStep(2);
  }

  function validateDocumentDetails(): boolean {
    setError(null);
    if (!docDetails.document_type) {
      setError("Please select a document type.");
      return false;
    }
    if (!docDetails.department.trim()) {
      setError("Department or program is required.");
      return false;
    }
    const yearNum = parseInt(docDetails.issue_year);
    if (isNaN(yearNum) || yearNum < 1980 || yearNum > new Date().getFullYear()) {
      setError("Invalid issue year.");
      return false;
    }
    const fields = METADATA_FIELDS[evidenceType] || [];
    for (const f of fields) {
      if (f.required && !metadataValues[f.key]?.trim()) {
        setError(`"${f.label}" is required for evidence type "${evidenceType}".`);
        return false;
      }
    }

    import("@/lib/schemas/document").then(({ documentSchema }) => {
      // Silent Zod parse - we still rely on our complex interdependent form logic
      // This is mostly to ensure payload adheres strictly to shape.
      documentSchema.safeParse({
        student_id: holderMode === "existing" ? selectedStudentId : "pending",
        document_type: docDetails.document_type,
        department: docDetails.department,
        issue_date: docDetails.issue_year + "-01-01",
      });
    }).catch(console.error);

    if (customIdAgreed) {
      const customId = customDocumentId.trim();
      if (!customId) {
        setError("Custom Document ID is required after choosing custom ID mode.");
        return false;
      }
      if (customId.length < 3 || customId.length > 80) {
        setError("Custom Document ID must be between 3 and 80 characters.");
        return false;
      }
      if (!/^[A-Za-z0-9\-_/]+$/.test(customId)) {
        setError("Custom Document ID may contain only letters, numbers, hyphens, underscores, or slashes.");
        return false;
      }
    }
    return true;
  }

  function handleNextToStep3() {
    if (validateDocumentDetails()) setStep(3);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (!validateDocumentDetails()) {
        setLoading(false);
        return;
      }

      // Resolve Student / Holder
      let finalStudentId = "";
      let finalHolderName = "";
      let finalHolderEmail = "";

      if (holderMode === "existing") {
        finalStudentId = selectedStudentId;
        finalHolderName = selectedStudent?.full_name || "";
      } else if (holderMode === "new") {
        // Create the student inline via API
        const created = await registerStudent({
          student_number: newStudent.student_number.trim(),
          full_name: newStudent.full_name.trim(),
          email: newStudent.email.trim() || undefined,
          department: newStudent.department.trim() || undefined,
          program: newStudent.department.trim() || undefined,
        });
        finalStudentId = created.id;
        finalHolderName = created.full_name;
        finalHolderEmail = created.email || "";
      } else {
        finalHolderName = unlinkedHolder.full_name.trim();
        finalHolderEmail = unlinkedHolder.email.trim();
      }

      // 3. Build Payload
      const form = new FormData();
      form.append("holder_name", finalHolderName);
      if (finalHolderEmail) form.append("holder_email", finalHolderEmail);
      form.append("document_type", docDetails.document_type);
      form.append("department", docDetails.department.trim());
      form.append("issue_year", docDetails.issue_year);
      if (docDetails.grade_class.trim()) form.append("grade_class", docDetails.grade_class.trim());
      if (finalStudentId) form.append("student_id", finalStudentId);
      
      form.append("evidence_type", evidenceType);
      
      const meta: Record<string, string> = {};
      for (const f of metaFields) {
        const v = metadataValues[f.key]?.trim();
        if (v) meta[f.key] = v;
      }
      meta.qr_position = qrPosition;
      form.append("qr_position", qrPosition);
      form.append("document_metadata", JSON.stringify(meta));

      if (customIdAgreed) {
        form.append("custom_document_id", customDocumentId.trim());
        form.append("custom_id_agreed_at", customIdAgreedAt || new Date().toISOString());
      }

      if (expiryMode === "date" && expiryDate) {
        form.append("expires_at", new Date(expiryDate).toISOString());
      } else if (expiryMode === "duration") {
        const years = parseInt(expiryDuration);
        if (!isNaN(years) && years > 0) {
          const d = new Date();
          d.setFullYear(d.getFullYear() + years);
          form.append("expires_at", d.toISOString());
        }
      }

      if (sourceFile) {
        form.append("source_file", sourceFile);
      }

      // Submit
      const payload = await registerDocument(form);
      setRegisteredDoc({
        publicId: payload.public_document_id,
        qrUrl: payload.qr_public_url || "",
        stampedPdfUrl: payload.stamped_pdf_url,
        holderName: finalHolderName,
        documentType: docDetails.document_type,
        department: docDetails.department,
        issueYear: docDetails.issue_year,
        gradeClass: docDetails.grade_class,
        status: payload.status,
        hasSourceFile: payload.has_source_file,
        qrPosition: qrPosition,
      });
      showToast(sourceFile ? "Document registered successfully." : "Record created. Attach the PDF before approval.", "success");

    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setLoading(false);
    }
  }

  function resetCustomIdChoice() {
    setCustomIdPanelOpen(false);
    setCustomIdTermsChecked(false);
    setCustomIdAgreed(false);
    setCustomDocumentId("");
    setCustomIdAgreedAt(null);
  }

  function confirmCustomIdTerms() {
    setCustomIdAgreed(true);
    setCustomIdPanelOpen(false);
    setCustomIdAgreedAt(new Date().toISOString());
  }

  function handleReset() {
    setRegisteredDoc(null);
    setStep(1);
    setHolderMode("existing");
    setSelectedStudentId("");
    setNewStudent({ student_number: "", full_name: "", email: "", department: "" });
    setUnlinkedHolder({ full_name: "", email: "" });
    setDocDetails({ document_type: "", department: "", issue_year: String(new Date().getFullYear()), grade_class: "" });
    setShowAdvanced(false);
    setEvidenceType(instSettings?.default_evidence_type || "full_transcript");
    setQrPosition(instSettings?.default_qr_position || "bottom_right");
    setMetadataValues({});
    setSourceFile(null);
    resetCustomIdChoice();
  }

  const holderLabel = instSettings?.holder_label || "Holder";
  const metaFields = METADATA_FIELDS[evidenceType] || [];

  function holderSummary(): string {
    if (holderMode === "existing") {
      return selectedStudent
        ? `${selectedStudent.full_name} (${selectedStudent.student_number})`
        : "—";
    }
    if (holderMode === "new") {
      return `${newStudent.full_name} (${newStudent.student_number}) — new profile`;
    }
    return unlinkedHolder.full_name || "—";
  }

  const docTypeLabel = DOCUMENT_TYPES.find((t) => t.value === docDetails.document_type)?.label ?? docDetails.document_type;

  if (accessDenied) return (
    <div className="container-page">
      <div className="card mx-auto max-w-md text-center">
        <p className="text-red-700 text-sm">Your role cannot register documents.</p>
        <Link href="/dashboard" className="btn btn-outline mt-4">Back</Link>
      </div>
    </div>
  );

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-6">
        
        {/* Progress Header */}
        {!registeredDoc && (
          <div className="mb-8">
            <div className="flex items-center justify-between mb-4">
              <Link href="/dashboard" className="text-sm text-slate-400 hover:text-brand-700 transition-colors">← Dashboard</Link>
              <Link href="/dashboard/documents" className="text-sm text-slate-400 hover:text-brand-700 transition-colors">All Documents →</Link>
            </div>

            {/* Primary Registration Choice (One by One vs. Bulk) */}
            <div className="flex rounded-xl bg-slate-100 p-1 text-sm font-medium border border-slate-200 shadow-inner max-w-md mx-auto mb-6">
              <div className="flex-1 py-2 text-center rounded-lg bg-white text-brand-700 shadow-sm font-semibold flex items-center justify-center gap-2">
                <span>📄</span> Register One by One
              </div>
              <Link
                href="/dashboard/documents/bulk"
                className="flex-1 py-2 text-center rounded-lg text-slate-600 hover:text-slate-900 transition-colors flex items-center justify-center gap-2"
              >
                <span>📦</span> Bulk Register
              </Link>
            </div>

            <PageHeader
              title="Upload and Secure Document"
              subtitle="Upload the certificate PDF first when you have it. If the file is not ready, create the record now and attach the PDF before approval."
            />

            <div className="mb-4 rounded-lg border border-brand-200 bg-brand-50 p-5">
              <div className="grid gap-4 lg:grid-cols-[1fr_320px] lg:items-center">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Start here</p>
                  <h2 className="mt-2 text-lg font-bold text-slate-900">Upload the certificate or document PDF</h2>
                  <p className="mt-1 text-sm leading-6 text-slate-700">
                    Recommended path: DDVS uses this file to create the stamped, secure version after you confirm the holder and document details.
                  </p>
                  {planSlug && ["growth", "institutional"].includes(planSlug) && (
                    <div className="mt-3">
                      <Link href="/dashboard/templates" className="text-sm font-semibold text-brand-600 hover:text-brand-800 flex items-center gap-1">
                        Don't have finished documents yet? Generate documents from a template →
                      </Link>
                    </div>
                  )}
                </div>
                <div className="rounded-lg border border-brand-100 bg-white p-3">
                  <label className="mb-2 block text-sm font-semibold text-slate-800">PDF file</label>
                  <input
                    type="file"
                    accept="application/pdf"
                    onChange={(e) => handleSourceFileChange(e.target.files?.[0] || null)}
                    className="block w-full cursor-pointer text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-700 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-brand-800"
                  />
                  {sourceFile ? (
                    <p className="mt-2 break-all text-xs font-semibold text-emerald-700">Ready: {sourceFile.name}</p>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500">PDF only. No file yet? You can still create a pending record.</p>
                  )}
                </div>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <div className={`rounded-lg border p-4 ${step === 1 ? "border-brand-300 bg-brand-50" : "border-slate-200 bg-white"}`}>
                <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Step 1</p>
                <p className="mt-2 text-sm font-semibold text-slate-900">Identify the holder</p>
                <p className="mt-1 text-sm text-slate-600">Find an existing profile, create one inline, or issue without a profile.</p>
              </div>
              <div className={`rounded-lg border p-4 ${step === 2 ? "border-brand-300 bg-brand-50" : "border-slate-200 bg-white"}`}>
                <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Step 2</p>
                <p className="mt-2 text-sm font-semibold text-slate-900">Describe the credential</p>
                <p className="mt-1 text-sm text-slate-600">Type, programme, year, evidence, and validity.</p>
              </div>
              <div className={`rounded-lg border p-4 ${step === 3 ? "border-brand-300 bg-brand-50" : "border-slate-200 bg-white"}`}>
                <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Step 3</p>
                <p className="mt-2 text-sm font-semibold text-slate-900">Upload or save</p>
                <p className="mt-1 text-sm text-slate-600">Attach the final PDF for stamping, or save a pending record.</p>
              </div>
            </div>
          </div>
        )}

        {/* STEP 1: HOLDER */}
        {!registeredDoc && step === 1 && (
          <div className="card animate-in fade-in slide-in-from-bottom-4 duration-300">
            <h2 className="text-lg font-bold text-slate-800 mb-2">Who owns this credential?</h2>
            <p className="mb-4 text-sm text-slate-500">Start here so the document is connected to the right student or holder record.</p>
            
            <div className="flex flex-col gap-2 rounded-xl bg-slate-100 p-1 sm:flex-row mb-6">
              <button
                type="button"
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors ${holderMode === "existing" ? "bg-white shadow-sm text-brand-700" : "text-slate-500 hover:text-slate-700"}`}
                onClick={() => setHolderMode("existing")}
              >
                Find existing
              </button>
              <button
                type="button"
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors ${holderMode === "new" ? "bg-white shadow-sm text-brand-700" : "text-slate-500 hover:text-slate-700"}`}
                onClick={() => setHolderMode("new")}
              >
                Create and link
              </button>
              <button
                type="button"
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors ${holderMode === "unlinked" ? "bg-white shadow-sm text-brand-700" : "text-slate-500 hover:text-slate-700"}`}
                onClick={() => setHolderMode("unlinked")}
              >
                Issue without profile
              </button>
            </div>

            {holderMode === "existing" && (
              <div className="space-y-4">
                <input
                  className="input"
                  placeholder={`Search by name, number, email, or department…`}
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  autoComplete="off"
                />
                {selectedStudent && (
                  <div className="rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3 text-sm">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-brand-600">Selected</p>
                    <p className="font-semibold text-slate-900">{selectedStudent.full_name}</p>
                    <p className="text-xs text-slate-600">
                      {selectedStudent.student_number}
                      {selectedStudent.department ? ` · ${selectedStudent.department}` : ""}
                    </p>
                  </div>
                )}
                <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {studentsLoading && (
                    <div className="p-4 text-center text-sm text-slate-500">Searching…</div>
                  )}
                  {!studentsLoading &&
                    students.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className={`w-full text-left px-4 py-3 hover:bg-brand-50 transition-colors ${
                          selectedStudentId === s.id ? "bg-brand-50 border-l-4 border-brand-500" : ""
                        }`}
                        onClick={() => selectExistingStudent(s)}
                      >
                        <div className="font-semibold text-slate-800">{s.full_name}</div>
                        <div className="text-xs text-slate-500">
                          {s.student_number} · {s.department || "No department"}
                        </div>
                      </button>
                    ))}
                  {!studentsLoading && students.length === 0 && (
                    <div className="p-4 text-center text-sm text-slate-500">
                      {studentSearch.trim()
                        ? "No matches. Try another spelling, or create a new student."
                        : "Type to search your registry, or create a new student."}
                    </div>
                  )}
                </div>
                {!studentsLoading && studentTotal > students.length && (
                  <p className="text-xs text-slate-500">
                    Showing {students.length} of {studentTotal} matches — refine your search to narrow results.
                  </p>
                )}
              </div>
            )}

            {holderMode === "new" && (
              <div className="space-y-4">
                <p className="text-sm text-slate-500 mb-2">This will create a new student profile and link it to the document.</p>
                <TextField label="Full Name *" value={newStudent.full_name} onChange={(v) => setNewStudent(p => ({...p, full_name: v}))} placeholder="e.g. Jean Pierre Habimana" />
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label="Student Number *" value={newStudent.student_number} onChange={(v) => setNewStudent(p => ({...p, student_number: v}))} placeholder="e.g. 2300123" />
                  <TextField label="Email (Optional)" type="email" value={newStudent.email} onChange={(v) => setNewStudent(p => ({...p, email: v}))} placeholder="For OTP verification" />
                </div>
                <TextField label="Department (Optional)" value={newStudent.department} onChange={(v) => setNewStudent(p => ({...p, department: v}))} placeholder="e.g. Computer Science" />
              </div>
            )}

            {holderMode === "unlinked" && (
              <div className="space-y-4">
                <p className="text-sm text-slate-500 mb-2">This creates a standalone document not linked to any student profile. Good for guests or temporary staff.</p>
                <TextField label="Full Name *" value={unlinkedHolder.full_name} onChange={(v) => setUnlinkedHolder(p => ({...p, full_name: v}))} placeholder="e.g. Guest Speaker Name" />
                <TextField label="Email (Optional)" type="email" value={unlinkedHolder.email} onChange={(v) => setUnlinkedHolder(p => ({...p, email: v}))} placeholder="For OTP verification" />
              </div>
            )}

            <div className="mt-8 flex justify-end">
              <button type="button" onClick={handleNextToStep2} className="btn btn-primary">
                Next: Document Details →
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: DOCUMENT DETAILS */}
        {!registeredDoc && step === 2 && (
          <div className="card animate-in fade-in slide-in-from-right-8 duration-300">
            <h2 className="text-lg font-bold text-slate-800 mb-2">Credential details</h2>
            <p className="mb-4 text-sm text-slate-500">Enter the information a verifier should see when they scan or search this document.</p>
            <div className="space-y-4">
              
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-800">Document Type *</label>
                  <select
                    className="input cursor-pointer bg-white text-slate-900 font-medium"
                    value={docDetails.document_type}
                    onChange={(e) => setDocDetails(p => ({...p, document_type: e.target.value}))}
                    required
                  >
                    <option value="" disabled className="text-slate-400">Select document type...</option>
                    {DOCUMENT_TYPES.map((item) => (
                      <option key={item.value} value={item.value} className="text-slate-900 bg-white py-1">
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>
                <TextField label="Issue Year *" type="number" value={docDetails.issue_year} onChange={(v) => setDocDetails(p => ({...p, issue_year: v}))} min={1980} max={new Date().getFullYear()} required />
              </div>

              <TextField label="Department or Program *" value={docDetails.department} onChange={(v) => setDocDetails(p => ({...p, department: v}))} placeholder="e.g. Computer Science" required />

              {/* Advanced Toggle */}
              <div className="border-t border-slate-100 pt-4 mt-6">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors"
                >
                  <span>Advanced options</span>
                  <span className="text-slate-400 text-xs">{showAdvanced ? "Hide ▲" : "Show ▼"} — grade, expiry, evidence, custom ID</span>
                </button>

                {showAdvanced && (
                  <div className="mt-4 space-y-5 rounded-xl border border-slate-200 bg-slate-50/60 p-5">
                    
                    <TextField label="Grade or Class" value={docDetails.grade_class} onChange={(v) => setDocDetails(p => ({...p, grade_class: v}))} placeholder="e.g. First Class Honours — leave blank if not applicable" />

                    {/* Evidence Type */}
                    <div>
                      <label className="mb-1 block text-sm font-medium">Evidence Type</label>
                      <select className="input" value={evidenceType} onChange={(e) => { setEvidenceType(e.target.value); setMetadataValues({}); }}>
                        {EVIDENCE_TYPES.map((et) => <option key={et.value} value={et.value}>{et.label}</option>)}
                      </select>
                    </div>

                    {/* Dynamic Metadata Fields */}
                    {metaFields.length > 0 && (
                      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Evidence Details</p>
                        {metaFields.map((f) => (
                          <div key={f.key}>
                            <label className="mb-1 block text-sm font-medium">{f.label}{f.required && <span className="ml-1 text-red-500">*</span>}</label>
                            <input className="input" value={metadataValues[f.key] || ""} onChange={(e) => handleMetaChange(f.key, e.target.value)} placeholder={f.key.includes("date") ? "YYYY-MM-DD" : ""} />
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Expiry */}
                    <div>
                      <label className="mb-1 block text-sm font-medium">Document Validity</label>
                      <div className="flex flex-wrap gap-2 mb-2">
                        {(["never", "date", "duration"] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setExpiryMode(mode)}
                            className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${
                              expiryMode === mode ? "bg-brand-600 text-white border-brand-600" : "bg-white text-slate-600 border-slate-300 hover:border-brand-400"
                            }`}
                          >
                            {mode === "never" ? "Never expires" : mode === "date" ? "Specific date" : "After a duration"}
                          </button>
                        ))}
                      </div>
                      {expiryMode === "date" && <input type="date" className="input" value={expiryDate} min={new Date().toISOString().split("T")[0]} onChange={(e) => setExpiryDate(e.target.value)} />}
                      {expiryMode === "duration" && (
                        <select className="input w-auto" value={expiryDuration} onChange={(e) => setExpiryDuration(e.target.value)}>
                          {[1, 2, 3, 5, 10].map((y) => <option key={y} value={y}>{y} year{y > 1 ? "s" : ""} from today</option>)}
                        </select>
                      )}
                    </div>

                    {/* Custom Document ID */}
                    <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-800">
                      {!customIdPanelOpen && !customIdAgreed && (
                        <>
                          <p className="font-semibold">DVS will automatically generate a secure Document ID.</p>
                          <button type="button" className="mt-2 text-xs font-semibold text-brand-700 underline" onClick={() => setCustomIdPanelOpen(true)}>Need your own Document ID?</button>
                        </>
                      )}
                      {customIdPanelOpen && !customIdAgreed && (
                        <div className="space-y-3">
                          <h3 className="font-semibold text-slate-900">Custom Document ID — Please Read</h3>
                          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700 text-xs">
                            <li>Permanent — cannot be changed after registration.</li>
                            <li>Must be unique across the entire DVS platform.</li>
                          </ul>
                          <label className="flex items-start gap-2 text-sm text-slate-700">
                            <input type="checkbox" className="mt-1" checked={customIdTermsChecked} onChange={(e) => setCustomIdTermsChecked(e.target.checked)} />
                            <span>I agree to these terms.</span>
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" className="btn btn-primary text-sm" disabled={!customIdTermsChecked} onClick={confirmCustomIdTerms}>Continue with Custom ID</button>
                            <button type="button" className="btn btn-outline text-sm" onClick={resetCustomIdChoice}>Cancel</button>
                          </div>
                        </div>
                      )}
                      {customIdAgreed && (
                        <div>
                          <TextField label="Your Custom Document ID" value={customDocumentId} onChange={setCustomDocumentId} placeholder="e.g. AUCA/2026/CS/001" required />
                          <button type="button" className="mt-2 text-xs font-semibold text-brand-700 underline" onClick={resetCustomIdChoice}>Cancel, use auto-generated ID</button>
                        </div>
                      )}
                    </div>

                  </div>
                )}
              </div>

              <div className="mt-8 flex gap-3">
                <button type="button" onClick={() => setStep(1)} className="btn btn-outline flex-1">
                  ← Back
                </button>
                <button type="button" onClick={handleNextToStep3} className="btn btn-primary flex-1">
                  Next: Upload PDF →
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: PDF + REVIEW */}
        {!registeredDoc && step === 3 && (
          <div className="card animate-in fade-in slide-in-from-right-8 duration-300">
            <h2 className="text-lg font-bold text-slate-800 mb-2">Upload PDF or save record</h2>
            <p className="text-sm text-slate-500 mb-4">
              Review the summary. Attach the PDF to stamp and secure it now, or create a pending record if the file is not ready.
            </p>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm space-y-2 mb-6">
              <p><span className="font-medium text-slate-600">{holderLabel}:</span> {holderSummary()}</p>
              <p><span className="font-medium text-slate-600">Type:</span> {docTypeLabel || "—"}</p>
              <p><span className="font-medium text-slate-600">Department:</span> {docDetails.department || "—"}</p>
              <p><span className="font-medium text-slate-600">Issue year:</span> {docDetails.issue_year}</p>
              {docDetails.grade_class && (
                <p><span className="font-medium text-slate-600">Grade:</span> {docDetails.grade_class}</p>
              )}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium">Certificate PDF</label>
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => handleSourceFileChange(e.target.files?.[0] || null)}
                  className="block w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-semibold file:bg-brand-50 file:text-brand-700 hover:file:bg-brand-100 cursor-pointer"
                />
                {sourceFile && (
                  <p className="mt-1 text-xs text-emerald-700">Selected: {sourceFile.name}</p>
                )}
                {!sourceFile && (
                  <p className="mt-1 text-xs text-amber-700">
                    Without a PDF, DDVS will save this as pending. It will not create a QR code, stamped PDF, or active verification until a PDF is attached and approved.
                  </p>
                )}
              </div>

              {/* QR Code & Stamp Placement */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="block text-sm font-semibold text-slate-800">
                      QR Code & Verification Stamp Placement
                    </label>
                    <p className="text-xs text-slate-500">
                      Choose where the official DDVS verification stamp will appear on the document.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                    {qrPosition === "bottom_right" && "Bottom Right ↘"}
                    {qrPosition === "bottom_left" && "Bottom Left ↙"}
                    {qrPosition === "top_left" && "Top Left ↖"}
                    {qrPosition === "top_right" && "Top Right ↗"}
                  </span>
                </div>

                {/* Visual Document Layout Preview */}
                <div className="relative mx-auto w-full max-w-sm rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 p-3 aspect-[4/3] flex flex-col justify-between overflow-hidden select-none">
                  {/* Mock Certificate Background */}
                  <div className="absolute inset-2 pointer-events-none rounded border border-amber-200/80 bg-white/80 shadow-inner flex flex-col items-center justify-center p-3 text-center">
                    <div className="h-2 w-16 bg-amber-300/60 rounded mb-1.5" />
                    <div className="h-2.5 w-28 bg-slate-200 rounded mb-1.5" />
                    <div className="h-1.5 w-20 bg-slate-100 rounded mb-3" />
                    <div className="w-full border-t border-slate-100 my-1" />
                    <div className="flex gap-4 opacity-50 mt-auto">
                      <div className="h-1 w-12 border-b border-slate-300" />
                      <div className="h-1 w-12 border-b border-slate-300" />
                    </div>
                  </div>

                  {/* Top corners */}
                  <div className="relative z-10 flex justify-between">
                    <button
                      type="button"
                      onClick={() => setQrPosition("top_left")}
                      className={`flex items-center justify-center p-1.5 rounded-lg text-xs font-medium transition-all ${
                        qrPosition === "top_left"
                          ? "bg-brand-600 text-white shadow-md ring-2 ring-brand-400/50"
                          : "bg-white/95 text-slate-600 border border-slate-200 hover:border-brand-400"
                      }`}
                    >
                      {qrPosition === "top_left" ? (
                        <span className="px-1 text-[10px] font-bold">✓ STAMP HERE</span>
                      ) : (
                        <span>↖ Top Left</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrPosition("top_right")}
                      className={`flex items-center justify-center p-1.5 rounded-lg text-xs font-medium transition-all ${
                        qrPosition === "top_right"
                          ? "bg-brand-600 text-white shadow-md ring-2 ring-brand-400/50"
                          : "bg-white/95 text-slate-600 border border-slate-200 hover:border-brand-400"
                      }`}
                    >
                      {qrPosition === "top_right" ? (
                        <span className="px-1 text-[10px] font-bold">✓ STAMP HERE</span>
                      ) : (
                        <span>Top Right ↗</span>
                      )}
                    </button>
                  </div>

                  {/* Bottom corners */}
                  <div className="relative z-10 flex justify-between mt-auto">
                    <button
                      type="button"
                      onClick={() => setQrPosition("bottom_left")}
                      className={`flex items-center justify-center p-1.5 rounded-lg text-xs font-medium transition-all ${
                        qrPosition === "bottom_left"
                          ? "bg-brand-600 text-white shadow-md ring-2 ring-brand-400/50"
                          : "bg-white/95 text-slate-600 border border-slate-200 hover:border-brand-400"
                      }`}
                    >
                      {qrPosition === "bottom_left" ? (
                        <span className="px-1 text-[10px] font-bold">✓ STAMP HERE</span>
                      ) : (
                        <span>↙ Bottom Left</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrPosition("bottom_right")}
                      className={`flex items-center justify-center p-1.5 rounded-lg text-xs font-medium transition-all ${
                        qrPosition === "bottom_right"
                          ? "bg-brand-600 text-white shadow-md ring-2 ring-brand-400/50"
                          : "bg-white/95 text-slate-600 border border-slate-200 hover:border-brand-400"
                      }`}
                    >
                      {qrPosition === "bottom_right" ? (
                        <span className="px-1 text-[10px] font-bold">✓ STAMP HERE</span>
                      ) : (
                        <span>Bottom Right ↘</span>
                      )}
                    </button>
                  </div>
                </div>

                {/* Quick Selection Buttons */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  {[
                    { id: "bottom_right", label: "Bottom Right", hint: "Standard" },
                    { id: "bottom_left", label: "Bottom Left", hint: "Alternate" },
                    { id: "top_right", label: "Top Right", hint: "Header" },
                    { id: "top_left", label: "Top Left", hint: "Header" },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setQrPosition(p.id)}
                      className={`py-1.5 px-2 rounded-lg text-xs font-medium border text-center transition-all ${
                        qrPosition === p.id
                          ? "border-brand-600 bg-brand-50 text-brand-800 font-semibold ring-1 ring-brand-500"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {p.label} <span className="opacity-50 text-[10px]">({p.hint})</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-6 flex gap-3">
                <button type="button" onClick={() => setStep(2)} className="btn btn-outline flex-1" disabled={loading}>
                  ← Back
                </button>
                <SubmitButton
                  label={sourceFile ? "Stamp and Secure Document" : "Create Pending Record"}
                  loadingLabel={sourceFile ? "Securing..." : "Saving..."}
                  isLoading={loading}
                  className="flex-1 w-full"
                />
              </div>
            </form>
          </div>
        )}

        {/* STEP 3: RESULT CARD */}
        {registeredDoc && (
          <div className="card animate-in zoom-in-95 duration-300">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-3">
                  <h2 className="text-xl font-bold text-slate-800">
                    {registeredDoc.status === "pending_approval" ? "Submitted for Approval" : "Document Issued Successfully"}
                  </h2>
                </div>
                <div className="space-y-1 text-sm">
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">Document ID</span><span className="font-mono font-bold text-slate-800">{registeredDoc.publicId}</span></div>
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">{holderLabel}</span><span className="text-slate-800">{registeredDoc.holderName}</span></div>
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">Type</span><span className="text-slate-800">{registeredDoc.documentType}</span></div>
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">Department</span><span className="text-slate-800">{registeredDoc.department}</span></div>
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">Year</span><span className="text-slate-800">{registeredDoc.issueYear}</span></div>
                  <div className="flex gap-2"><span className="w-32 font-medium text-slate-500">Stamp Position</span><span className="capitalize font-semibold text-brand-700">{registeredDoc.qrPosition?.replace("_", " ") || "Bottom right"}</span></div>
                </div>

                {registeredDoc.status === "pending_approval" ? (
                  <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-700 space-y-2">
                    <p className="font-semibold">
                      {registeredDoc.hasSourceFile === false ? "Pending PDF Upload" : "Awaiting Institution Admin Approval"}
                    </p>
                    <p>
                      {registeredDoc.hasSourceFile === false
                        ? "The document record was created, but it needs the official PDF before DDVS can stamp it, create the QR code, and activate public verification."
                        : "The admin has been notified by email. Once they approve, the document becomes active and gets cryptographically signed."}
                    </p>
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl border border-green-100 bg-green-50 p-3 text-xs text-green-700">
                    Active — print or attach the QR code to the certificate. Anyone can scan it to verify instantly.
                  </div>
                )}

                <div className="mt-6 flex flex-wrap gap-3">
                  <button type="button" className="btn btn-primary text-sm" onClick={handleReset}>Issue Another Document</button>
                  <Link href="/dashboard/documents" className="btn btn-outline text-sm">View All Documents</Link>
                  {registeredDoc.status !== "pending_approval" && (
                    <>
                      <Link href={`/verify/${encodeURIComponent(registeredDoc.publicId)}`} target="_blank" className="btn btn-outline text-sm">Test Verification Page</Link>
                      {registeredDoc.stampedPdfUrl && (
                        <a href={`${resolveApiBase()}/documents/${encodeURIComponent(registeredDoc.publicId)}/download`} target="_blank" rel="noreferrer" className="btn btn-primary text-sm" download>Download Stamped PDF</a>
                      )}
                    </>
                  )}
                </div>
              </div>
              
              {registeredDoc.status !== "pending_approval" && registeredDoc.qrUrl && (
                <div className="shrink-0 text-center bg-slate-50 p-3 rounded-2xl border border-slate-100">
                  <p className="text-xs font-semibold text-slate-500 mb-2 uppercase tracking-wide">Verification QR</p>
                  <img src={`${resolveBackendOrigin()}${registeredDoc.qrUrl}`} alt="QR Code" className="h-40 w-40 rounded-xl bg-white p-2 shadow-sm border border-slate-200" />
                  <a href={`${resolveBackendOrigin()}${registeredDoc.qrUrl}`} download={`${registeredDoc.publicId}-qr.png`} className="mt-3 inline-block text-xs font-medium text-brand-700 hover:text-brand-800">↓ Download Image</a>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function RegisterDocumentWizardFallback() {
  return (
    <div className="container-page py-8">
      <div role="status" aria-label="Loading registration form">
        <CardSkeleton />
      </div>
    </div>
  );
}

export default function RegisterDocumentPage() {
  return (
    <Suspense fallback={<RegisterDocumentWizardFallback />}>
      <RegisterDocumentWizardPage />
    </Suspense>
  );
}
