"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import TextField from "@/components/form/TextField";
import StatusBadge from "@/components/StatusBadge";
import {
  getStudent,
  updateStudent,
  addAcademicRecord,
  deleteAcademicRecord,
  bulkSaveAcademicRecords,
  type Student,
  type AcademicRecordCreate,
} from "@/lib/services/students";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { CardSkeleton } from "@/components/Skeleton";
import { showToast } from "@/lib/toast";
import GradeSpreadsheet from "@/components/GradeSpreadsheet";
import { listDocumentPage, linkDocumentStudent, type DocumentListItem } from "@/lib/services/documents";
import { resolveApiBase } from "@/lib/api";

const LEVELS = ["Undergraduate", "Postgraduate", "Doctoral", "Diploma", "Certificate", "Short Course"];

type TabType = "overview" | "transcript" | "credentials" | "audit";

export default function StudentDetailPage({ params }: { params: { studentId: string } }) {
  const { studentId } = params;
  const { user: currentUser } = useDashboardAuth();
  const [student, setStudent] = useState<Student | null>(null);
  const [documents, setDocuments] = useState<DocumentListItem[]>([]);
  const [unlinkedDocs, setUnlinkedDocs] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [addingRecord, setAddingRecord] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>("overview");

  // Modal State for linking existing unlinked document
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [selectedDocIdToLink, setSelectedDocIdToLink] = useState("");
  const [linking, setLinking] = useState(false);

  const [form, setForm] = useState({
    student_number: "",
    full_name: "",
    national_id: "",
    date_of_birth: "",
    email: "",
    phone: "",
    program: "",
    department: "",
    level: "",
    enrollment_year: "",
    graduation_year: "",
  });

  function setF(field: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function load() {
    setLoading(true);
    try {
      const [s, docsPage, allDocsPage] = await Promise.all([
        getStudent(studentId),
        listDocumentPage({ student_id: studentId, limit: 100 }).catch(() => ({ items: [] })),
        listDocumentPage({ limit: 100 }).catch(() => ({ items: [] })),
      ]);
      setStudent(s);
      setDocuments(docsPage.items);
      // filter documents that have no student_id
      setUnlinkedDocs(allDocsPage.items.filter((d) => !d.student_id));

      setForm({
        student_number: s.student_number,
        full_name: s.full_name,
        national_id: s.national_id ?? "",
        date_of_birth: s.date_of_birth ?? "",
        email: s.email ?? "",
        phone: s.phone ?? "",
        program: s.program ?? "",
        department: s.department ?? "",
        level: s.level ?? "",
        enrollment_year: s.enrollment_year?.toString() ?? "",
        graduation_year: s.graduation_year?.toString() ?? "",
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load student.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [studentId]);

  const canWrite = currentUser.role === "institution_admin" || currentUser.role === "registrar";

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!form.student_number.trim() || !form.full_name.trim()) {
      showToast("Student number and full name are required.", "error");
      return;
    }
    const currentYear = new Date().getFullYear();
    const enrollmentYear = form.enrollment_year ? parseInt(form.enrollment_year) : undefined;
    const graduationYear = form.graduation_year ? parseInt(form.graduation_year) : undefined;
    setSaving(true);
    try {
      const updated = await updateStudent(studentId, {
        student_number: form.student_number.trim(),
        full_name: form.full_name.trim(),
        national_id: form.national_id.trim() || undefined,
        date_of_birth: form.date_of_birth || undefined,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        program: form.program.trim() || undefined,
        department: form.department.trim() || undefined,
        level: form.level || undefined,
        enrollment_year: enrollmentYear,
        graduation_year: graduationYear,
      });
      setStudent(updated);
      showToast("Student profile updated successfully.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update student.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveTranscript(records: AcademicRecordCreate[]) {
    setAddingRecord(true);
    try {
      await bulkSaveAcademicRecords(studentId, records);
      showToast("Transcript saved successfully.", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save transcript", "error");
    } finally {
      setAddingRecord(false);
    }
  }

  async function handleLinkDocumentSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedDocIdToLink) {
      showToast("Please select a document to link.", "error");
      return;
    }
    setLinking(true);
    try {
      await linkDocumentStudent(selectedDocIdToLink, studentId);
      showToast("Document linked to student successfully.", "success");
      setShowLinkModal(false);
      setSelectedDocIdToLink("");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to link document", "error");
    } finally {
      setLinking(false);
    }
  }

  async function handleUnlinkDocument(publicDocId: string) {
    if (!confirm("Are you sure you want to unlink this document from the student?")) return;
    try {
      await linkDocumentStudent(publicDocId, null);
      showToast("Document unlinked successfully.", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to unlink document", "error");
    }
  }

  if (loading) {
    return (
      <div className="container-page">
        <div className="mx-auto max-w-5xl"><CardSkeleton /></div>
      </div>
    );
  }

  if (!student) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          <p className="text-sm text-red-700">Student not found.</p>
          <Link href="/dashboard/students" className="btn btn-outline mt-4">Back to Students</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-6">

        {/* Student Top Header Card */}
        <div className="card">
          <PageHeader
            title={student.full_name}
            subtitle={`Student ID: ${student.student_number} · ${student.program || "General Student"} · ${student.department || "N/A"}`}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Link href="/dashboard/students" className="btn btn-outline text-xs">← Students List</Link>
                {canWrite && (
                  <>
                    <button
                      onClick={() => setShowLinkModal(true)}
                      className="btn btn-outline text-xs text-brand-700 border-brand-300 hover:bg-brand-50"
                    >
                      🔗 Link Existing Document
                    </button>
                    <Link
                      href={`/dashboard/documents/new?studentId=${studentId}`}
                      className="btn btn-primary text-xs"
                    >
                      + Issue Credential
                    </Link>
                  </>
                )}
              </div>
            }
          />

          {/* Quick Metrics Bar */}
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-brand-100 bg-brand-50/60 p-3">
              <span className="text-xs font-bold uppercase tracking-widest text-brand-700">Level & Program</span>
              <p className="mt-1 text-sm font-semibold text-slate-900">{student.level || "Standard"} — {student.program || "Unassigned"}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="text-xs font-bold uppercase tracking-widest text-slate-500">Academic Records</span>
              <p className="mt-1 text-sm font-semibold text-slate-900">{student.academic_records.length} courses logged</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <span className="text-xs font-bold uppercase tracking-widest text-slate-500">Issued Credentials</span>
              <p className="mt-1 text-sm font-semibold text-slate-900">{documents.length} verified documents</p>
            </div>
          </div>

          {/* Structured Navigation Tabs */}
          <div className="mt-6 flex border-b border-slate-200 space-x-4">
            <button
              onClick={() => setActiveTab("overview")}
              className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === "overview"
                  ? "border-brand-600 text-brand-700"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              👤 Bio & Profile
            </button>
            <button
              onClick={() => setActiveTab("transcript")}
              className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === "transcript"
                  ? "border-brand-600 text-brand-700"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              🎓 Academic Transcript ({student.academic_records.length})
            </button>
            <button
              onClick={() => setActiveTab("credentials")}
              className={`pb-3 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === "credentials"
                  ? "border-brand-600 text-brand-700"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              📜 Issued Credentials ({documents.length})
            </button>
          </div>
        </div>

        {/* Tab 1: Bio & Profile */}
        {activeTab === "overview" && (
          <div className="card">
            <h2 className="text-base font-semibold text-slate-900 mb-4">Student Profile & Personal Metadata</h2>
            {canWrite ? (
              <form className="grid gap-4" onSubmit={handleSave}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label="Student Number *" value={form.student_number} onChange={(v) => setF("student_number", v)} required />
                  <TextField label="Full Name *" value={form.full_name} onChange={(v) => setF("full_name", v)} required />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label="Program / Course" value={form.program} onChange={(v) => setF("program", v)} placeholder="e.g. BSc Computer Science" />
                  <TextField label="Department" value={form.department} onChange={(v) => setF("department", v)} placeholder="e.g. School of Computing" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-900">Level</label>
                    <select className="input" value={form.level} onChange={(e) => setF("level", e.target.value)}>
                      <option value="">Select level (optional)</option>
                      {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </div>
                  <TextField label="National ID" value={form.national_id} onChange={(v) => setF("national_id", v)} placeholder="Optional" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label="Enrollment Year" value={form.enrollment_year} onChange={(v) => setF("enrollment_year", v)} type="number" min={1900} max={new Date().getFullYear() + 1} />
                  <TextField label="Graduation Year" value={form.graduation_year} onChange={(v) => setF("graduation_year", v)} type="number" placeholder="e.g. 2026" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField label="Email" value={form.email} onChange={(v) => setF("email", v)} type="email" placeholder="Optional" />
                  <TextField label="Phone" value={form.phone} onChange={(v) => setF("phone", v)} placeholder="Optional" />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-900">Date of Birth</label>
                  <input type="date" className="input max-w-xs" value={form.date_of_birth} onChange={(e) => setF("date_of_birth", e.target.value)} />
                </div>
                <div className="flex justify-end pt-2">
                  <SubmitButton label="Save Changes" loadingLabel="Saving..." isLoading={saving} />
                </div>
              </form>
            ) : (
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                {[
                  ["Student Number", student.student_number],
                  ["Program", student.program],
                  ["Department", student.department],
                  ["Level", student.level],
                  ["National ID", student.national_id],
                  ["Enrollment Year", student.enrollment_year],
                  ["Graduation Year", student.graduation_year],
                  ["Email", student.email],
                  ["Phone", student.phone],
                ].map(([label, value]) =>
                  value ? (
                    <div key={String(label)} className="rounded border border-slate-100 p-3 bg-slate-50/50">
                      <dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</dt>
                      <dd className="mt-1 font-medium text-slate-800">{String(value)}</dd>
                    </div>
                  ) : null
                )}
              </dl>
            )}
          </div>
        )}

        {/* Tab 2: Academic Transcript */}
        {activeTab === "transcript" && (
          <div className="card space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Academic Records & Grades</h2>
              <p className="text-sm text-slate-500">Manage course grades and credits for transcript verification.</p>
            </div>
            <GradeSpreadsheet
              initialRecords={student.academic_records.map((r) => ({
                course_code: r.course_code ?? undefined,
                course_name: r.course_name,
                credits: r.credits ?? undefined,
                grade: r.grade ?? undefined,
                score: r.score ?? undefined,
                semester: r.semester ?? undefined,
                academic_year: r.academic_year ?? undefined,
              }))}
              onSave={handleSaveTranscript}
              saving={addingRecord}
              readOnly={!canWrite}
            />
          </div>
        )}

        {/* Tab 3: Issued Credentials */}
        {activeTab === "credentials" && (
          <div className="card space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Issued Certificates & Credentials</h2>
                <p className="text-sm text-slate-500">Official documents linked to {student.full_name}.</p>
              </div>
              {canWrite && (
                <button
                  onClick={() => setShowLinkModal(true)}
                  className="btn btn-outline text-xs text-brand-700 border-brand-300 hover:bg-brand-50"
                >
                  🔗 Link Unlinked Document
                </button>
              )}
            </div>

            {documents.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center">
                <p className="text-sm text-slate-500">No credentials linked to this student yet.</p>
                {canWrite && (
                  <div className="mt-3 flex justify-center gap-3">
                    <button onClick={() => setShowLinkModal(true)} className="btn btn-outline text-xs">
                      Link Existing Document
                    </button>
                    <Link href={`/dashboard/documents/new?studentId=${studentId}`} className="btn btn-primary text-xs">
                      Issue New Certificate
                    </Link>
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-slate-500 bg-slate-50">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Document ID</th>
                      <th className="py-2.5 px-3 font-semibold">Type</th>
                      <th className="py-2.5 px-3 font-semibold">Department</th>
                      <th className="py-2.5 px-3 font-semibold">Issue Year</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {documents.map((doc) => (
                      <tr key={doc.id} className="border-b border-slate-100 hover:bg-slate-50/50">
                        <td className="py-2.5 px-3 font-mono text-xs font-semibold text-slate-900">{doc.public_document_id}</td>
                        <td className="py-2.5 px-3 text-slate-800">{doc.document_type}</td>
                        <td className="py-2.5 px-3 text-slate-600">{doc.department}</td>
                        <td className="py-2.5 px-3 text-slate-600">{doc.issue_year}</td>
                        <td className="py-2.5 px-3">
                          <StatusBadge status={
                            doc.status === "active" ? "VERIFIED" :
                            doc.status === "revoked" ? "REVOKED" :
                            doc.status === "disputed" ? "DISPUTED" :
                            doc.status === "pending_approval" ? "PENDING_APPROVAL" :
                            doc.status === "expired" ? "EXPIRED" : "NOT_FOUND"
                          } />
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-3">
                            <Link
                              href={`/verify?id=${doc.public_document_id}`}
                              className="text-xs font-semibold text-brand-700 underline"
                              target="_blank"
                            >
                              Verify
                            </Link>
                            {doc.stamped_pdf_key && (
                              <a
                                href={`${resolveApiBase()}/documents/${encodeURIComponent(doc.public_document_id)}/download`}
                                className="text-xs font-semibold text-slate-600 underline"
                                target="_blank"
                                rel="noreferrer"
                              >
                                Download PDF
                              </a>
                            )}
                            {canWrite && (
                              <button
                                onClick={() => handleUnlinkDocument(doc.public_document_id)}
                                className="text-xs font-medium text-red-600 hover:underline"
                                title="Unlink document from student"
                              >
                                Unlink
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Modal: Link Unlinked Document */}
        {showLinkModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="card w-full max-w-lg space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">Link Document to {student.full_name}</h3>
                <button onClick={() => setShowLinkModal(false)} className="text-slate-400 hover:text-slate-600">✕</button>
              </div>

              <form onSubmit={handleLinkDocumentSubmit} className="space-y-4">
                <p className="text-xs text-slate-600">
                  Select an unlinked document from your institution to associate with this student profile.
                </p>

                {unlinkedDocs.length === 0 ? (
                  <p className="text-xs text-amber-700 bg-amber-50 p-3 rounded border border-amber-200">
                    No unlinked documents found for your institution. All documents are currently attached to student profiles.
                  </p>
                ) : (
                  <div>
                    <label className="mb-1 block text-sm font-medium text-slate-900">Select Document</label>
                    <select
                      className="input"
                      value={selectedDocIdToLink}
                      onChange={(e) => setSelectedDocIdToLink(e.target.value)}
                      required
                    >
                      <option value="">-- Choose an unlinked document --</option>
                      {unlinkedDocs.map((d) => (
                        <option key={d.id} value={d.public_document_id}>
                          {d.public_document_id} — {d.holder_name} ({d.document_type}, {d.issue_year})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex justify-end gap-3 pt-2">
                  <button type="button" onClick={() => setShowLinkModal(false)} className="btn btn-outline text-xs">
                    Cancel
                  </button>
                  <SubmitButton
                    label="Confirm Link"
                    loadingLabel="Linking..."
                    isLoading={linking}
                    disabled={unlinkedDocs.length === 0}
                  />
                </div>
              </form>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
