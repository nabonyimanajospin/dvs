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
import { listDocumentPage, type DocumentListItem } from "@/lib/services/documents";
import { resolveApiBase } from "@/lib/api";

const LEVELS = ["Undergraduate", "Postgraduate", "Doctoral", "Diploma", "Certificate", "Short Course"];

const EMPTY_RECORD: AcademicRecordCreate = {
  course_code: "",
  course_name: "",
  credits: undefined,
  grade: "",
  score: undefined,
  semester: "",
  academic_year: "",
};

export default function StudentDetailPage({ params }: { params: { studentId: string } }) {
  const { studentId } = params;
  const { user: currentUser } = useDashboardAuth();
  const [student, setStudent] = useState<Student | null>(null);
  const [documents, setDocuments] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [addingRecord, setAddingRecord] = useState(false);
  const [showRecordForm, setShowRecordForm] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [newRecord, setNewRecord] = useState<AcademicRecordCreate>(EMPTY_RECORD);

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
      const [s, docsPage] = await Promise.all([
        getStudent(studentId),
        listDocumentPage({ student_id: studentId, limit: 100 }).catch(() => ({ items: [] })),
      ]);
      setStudent(s);
      setDocuments(docsPage.items);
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
    if (form.date_of_birth && new Date(form.date_of_birth) > new Date()) {
      showToast("Date of birth cannot be in the future.", "error");
      return;
    }
    if (enrollmentYear !== undefined && !Number.isNaN(enrollmentYear) && (enrollmentYear < 1900 || enrollmentYear > currentYear + 1)) {
      showToast(`Enrollment year must be between 1900 and ${currentYear + 1}.`, "error");
      return;
    }
    if (graduationYear !== undefined && !Number.isNaN(graduationYear) && (graduationYear < 1900 || graduationYear > currentYear + 10)) {
      showToast(`Graduation year must be between 1900 and ${currentYear + 10}.`, "error");
      return;
    }
    if (enrollmentYear !== undefined && graduationYear !== undefined && !Number.isNaN(enrollmentYear) && !Number.isNaN(graduationYear) && graduationYear < enrollmentYear) {
      showToast("Graduation year cannot be before enrollment year.", "error");
      return;
    }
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
      showToast("Student updated successfully.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update student.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddRecord(e: FormEvent) {
    e.preventDefault();
    if (!newRecord.course_name.trim()) {
      showToast("Course name is required.", "error");
      return;
    }
    setAddingRecord(true);
    try {
      await addAcademicRecord(studentId, {
        ...newRecord,
        course_name: newRecord.course_name.trim(),
        course_code: newRecord.course_code?.trim() || undefined,
        grade: newRecord.grade?.trim() || undefined,
        semester: newRecord.semester?.trim() || undefined,
        academic_year: newRecord.academic_year?.trim() || undefined,
      });
      showToast("Academic record added.", "success");
      setNewRecord(EMPTY_RECORD);
      setShowRecordForm(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to add record.", "error");
    } finally {
      setAddingRecord(false);
    }
  }

  async function handleDeleteRecord(recordId: string) {
    setDeletingId(recordId);
    try {
      await deleteAcademicRecord(studentId, recordId);
      showToast("Record deleted.", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to delete record.", "error");
    } finally {
      setDeletingId(null);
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

        {/* Student Info */}
        <div className="card">
          <PageHeader
            title={student.full_name}
            subtitle={`Student No: ${student.student_number}${student.program ? ` · ${student.program}` : ""}`}
            action={
              canWrite ? (
                <div className="flex items-center gap-2">
                  <Link href="/dashboard/students" className="btn btn-outline text-sm">← Students</Link>
                  <Link href={`/dashboard/documents/new?studentId=${studentId}`} className="btn btn-primary text-sm">+ Issue Credential</Link>
                </div>
              ) : (
                <Link href="/dashboard/students" className="btn btn-outline text-sm">← Students</Link>
              )
            }
          />

          <div className="mb-6 grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-brand-100 bg-brand-50 p-4">
              <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Profile</p>
              <p className="mt-2 text-sm font-semibold text-slate-900">Identity and programme details</p>
              <p className="mt-1 text-sm text-slate-600">Keep this clean before issuing official documents.</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-bold uppercase tracking-widest text-slate-500">Transcript</p>
              <p className="mt-2 text-sm font-semibold text-slate-900">{student.academic_records.length} academic records</p>
              <p className="mt-1 text-sm text-slate-600">Add grades once, then reuse them when producing evidence.</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-bold uppercase tracking-widest text-slate-500">Credentials</p>
              <p className="mt-2 text-sm font-semibold text-slate-900">{documents.length} issued documents</p>
              <p className="mt-1 text-sm text-slate-600">Certificates and verification PDFs linked to this holder.</p>
            </div>
          </div>

          {canWrite ? (
            <form className="mt-6 grid gap-4" onSubmit={handleSave}>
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
                  <label className="mb-1 block text-sm font-medium">Level</label>
                  <select className="input" value={form.level} onChange={(e) => setF("level", e.target.value)}>
                    <option value="">Select level (optional)</option>
                    {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
                <TextField label="National ID" value={form.national_id} onChange={(v) => setF("national_id", v)} placeholder="Optional" />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="Enrollment Year" value={form.enrollment_year} onChange={(v) => setF("enrollment_year", v)} type="number" min={1900} max={new Date().getFullYear() + 1} placeholder={`e.g. ${new Date().getFullYear()}`} />
                <TextField label="Graduation Year" value={form.graduation_year} onChange={(v) => setF("graduation_year", v)} type="number" placeholder="e.g. 2026" />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="Email" value={form.email} onChange={(v) => setF("email", v)} type="email" placeholder="Optional" />
                <TextField label="Phone" value={form.phone} onChange={(v) => setF("phone", v)} placeholder="Optional" />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium">Date of Birth</label>
                <input type="date" className="input" value={form.date_of_birth} onChange={(e) => setF("date_of_birth", e.target.value)} />
              </div>
              <SubmitButton label="Save Changes" loadingLabel="Saving..." isLoading={saving} />
            </form>
          ) : (
            <dl className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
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
                  <div key={String(label)}>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</dt>
                    <dd className="mt-0.5 text-slate-800">{String(value)}</dd>
                  </div>
                ) : null
              )}
            </dl>
          )}
        </div>

        {/* Academic Records */}
        <div className="card">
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

        {/* Issued Credentials */}
        <div className="card">
          <div className="flex items-start justify-between flex-wrap gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Issued Credentials</h2>
              <p className="text-sm text-slate-500">Official certificates, clearances, or licenses issued to this student.</p>
            </div>
          </div>

          {documents.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">No credentials issued yet.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Document ID</th>
                    <th className="py-2 pr-4 font-medium">Type</th>
                    <th className="py-2 pr-4 font-medium">Issue Year</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((doc) => (
                    <tr key={doc.id} className="border-b border-slate-100 last:border-b-0">
                      <td className="py-2 pr-4 font-mono text-xs text-slate-700">{doc.public_document_id}</td>
                      <td className="py-2 pr-4 text-slate-800">{doc.document_type}</td>
                      <td className="py-2 pr-4 text-slate-600">{doc.issue_year}</td>
                      <td className="py-2 pr-4">
                        <StatusBadge status={
                          doc.status === "active" ? "VERIFIED" :
                          doc.status === "revoked" ? "REVOKED" :
                          doc.status === "disputed" ? "DISPUTED" :
                          doc.status === "pending_approval" ? "PENDING_APPROVAL" :
                          doc.status === "expired" ? "EXPIRED" : "NOT_FOUND"
                        } />
                      </td>
                      <td className="py-2 flex gap-3">
                        <Link
                          href={`/verify?id=${doc.public_document_id}`}
                          className="text-xs font-semibold text-brand-700 underline"
                          target="_blank"
                        >
                          Verify Link
                        </Link>
                        {doc.stamped_pdf_key && (
                          <a
                            href={`${resolveApiBase()}/documents/${encodeURIComponent(doc.public_document_id)}/download`}
                            className="text-xs font-semibold text-slate-500 underline"
                            target="_blank"
                            rel="noreferrer"
                          >
                            Download PDF
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
