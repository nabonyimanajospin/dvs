import { apiFetchWithAuth, resolveApiBase } from "@/lib/api";
import type { ApiEnvelope, Paginated } from "@/lib/api-types";

export type AcademicRecord = {
  id: string;
  course_code: string | null;
  course_name: string;
  credits: number | null;
  grade: string | null;
  score: number | null;
  semester: string | null;
  academic_year: string | null;
  created_at: string;
};

export type Student = {
  id: string;
  student_number: string;
  full_name: string;
  national_id: string | null;
  date_of_birth: string | null;
  email: string | null;
  phone: string | null;
  program: string | null;
  department: string | null;
  level: string | null;
  enrollment_year: number | null;
  graduation_year: number | null;
  created_at: string;
  academic_records: AcademicRecord[];
};

export type StudentListItem = {
  id: string;
  student_number: string;
  full_name: string;
  program: string | null;
  department: string | null;
  level: string | null;
  enrollment_year: number | null;
  graduation_year: number | null;
  /** False when a one-time code cannot reach this person. */
  has_email?: boolean;
  created_at: string;
};

export type StudentWorkspaceProfile = {
  id: string;
  student_number: string;
  full_name: string;
  national_id: string | null;
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  program: string | null;
  department: string | null;
  level: string | null;
  enrollment_year: number | null;
  graduation_year: number | null;
};

export type WorkspaceIssuedDocument = {
  id: string;
  public_document_id: string;
  document_type: string;
  status: string;
  issue_year: number;
  grade_class: string | null;
  registered_at: string;
  pdf_url: string | null;
  department: string;
};

export type StudentWorkspaceOut = {
  profile: StudentWorkspaceProfile;
  academic_records: AcademicRecord[];
  issued_documents: WorkspaceIssuedDocument[];
};


export type StudentCreate = {
  /** Leave out when registering and the system gives the next number itself. */
  student_number?: string;
  full_name: string;
  national_id?: string;
  date_of_birth?: string;
  email?: string;
  phone?: string;
  program?: string;
  department?: string;
  level?: string;
  enrollment_year?: number;
  graduation_year?: number;
};

export type AcademicRecordCreate = {
  course_code?: string;
  course_name: string;
  credits?: number;
  grade?: string;
  score?: number;
  semester?: string;
  academic_year?: string;
};

type StudentListResponse = Paginated<StudentListItem>;

type StudentListOptions = {
  search?: string;
  limit?: number;
  offset?: number;
};

export async function listStudentPage(options: StudentListOptions = {}): Promise<StudentListResponse> {
  const params = new URLSearchParams();
  if (options.search?.trim()) params.set("search", options.search.trim());
  params.set("limit", String(options.limit ?? 50));
  params.set("offset", String(options.offset ?? 0));
  const query = params.toString();
  const url = query ? `/students?${query}` : "/students";

  const res = await apiFetchWithAuth<ApiEnvelope<StudentListResponse>>(url);
  if (!res.success) throw new Error(res.error?.message || "Failed to load students");
  return res.data;
}

export async function listStudents(search?: string): Promise<StudentListItem[]> {
  const page = await listStudentPage({ search, limit: 50, offset: 0 });
  return page.items;
}

/** Everyone on the register with exactly this name, ignoring capitals, accents and the order of the words. */
export async function peopleNamed(fullName: string): Promise<StudentListItem[]> {
  const words = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(" ");
  const longest = fullName.trim().split(/\s+/).sort((left, right) => right.length - left.length)[0] ?? "";
  if (longest.length < 2) return [];
  const page = await listStudentPage({ search: longest, limit: 200, offset: 0 });
  return page.items.filter((student) => words(student.full_name) === words(fullName)).slice(0, 5);
}

/** Gives an email to somebody who has none. The server refuses it when there already is one. */
export async function addStudentEmail(studentId: string, email: string): Promise<{ id: string; email: string }> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ id: string; email: string }>>(`/students/${studentId}/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!res.success) throw new Error(res.error?.message || "The email could not be saved.");
  return res.data;
}

export async function getStudent(studentId: string): Promise<Student> {
  const res = await apiFetchWithAuth<ApiEnvelope<Student>>(`/students/${studentId}`);
  if (!res.success) throw new Error(res.error?.message || "Failed to load student");
  return res.data;
}

export async function getStudentWorkspace(studentId: string): Promise<StudentWorkspaceOut> {
  const res = await apiFetchWithAuth<ApiEnvelope<StudentWorkspaceOut>>(`/students/${studentId}/workspace`);
  if (!res.success) throw new Error(res.error?.message || "Failed to load student workspace");
  return res.data;
}

export async function registerStudent(payload: StudentCreate): Promise<Student> {
  const res = await apiFetchWithAuth<ApiEnvelope<Student>>("/students", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to register student");
  return res.data;
}

export async function updateStudent(studentId: string, payload: StudentCreate): Promise<Student> {
  const res = await apiFetchWithAuth<ApiEnvelope<Student>>(`/students/${studentId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to update student");
  return res.data;
}

export async function addAcademicRecord(
  studentId: string,
  payload: AcademicRecordCreate,
): Promise<AcademicRecord> {
  const res = await apiFetchWithAuth<ApiEnvelope<AcademicRecord>>(
    `/students/${studentId}/records`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to add academic record");
  return res.data;
}

export async function deleteAcademicRecord(
  studentId: string,
  recordId: string,
): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
    `/students/${studentId}/records/${recordId}`,
    { method: "DELETE" },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to delete record");
}

export async function bulkSaveAcademicRecords(
  studentId: string,
  payload: AcademicRecordCreate[],
): Promise<AcademicRecord[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<AcademicRecord[]>>(
    `/students/${studentId}/records/bulk`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to save transcript records");
  return res.data;
}

export type BulkStudentResult = {
  total: number;
  created_students: number;
  updated_students: number;
  records_added: number;
  failed: { row: number; error: string }[];
};

export async function bulkImportStudents(csvFile: File): Promise<BulkStudentResult> {
  const form = new FormData();
  form.append("csv_file", csvFile);
  const res = await apiFetchWithAuth<ApiEnvelope<BulkStudentResult>>("/students/bulk", {
    method: "POST",
    body: form,
  });
  if (!res.success) throw new Error(res.error?.message || "Bulk import failed");
  return res.data;
}

export function getStudentBulkTemplateUrl(): string {
  return `${resolveApiBase()}/students/bulk/template`;
}
