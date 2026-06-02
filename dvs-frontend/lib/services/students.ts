import { apiFetchWithAuth, API_BASE } from "@/lib/api";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code: string } | null;
  request_id?: string | null;
};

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
  created_at: string;
};

export type StudentCreate = {
  student_number: string;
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

export async function listStudents(search?: string): Promise<StudentListItem[]> {
  const url = search?.trim() ? `/students?search=${encodeURIComponent(search)}` : "/students";
  const res = await apiFetchWithAuth<ApiEnvelope<StudentListItem[]>>(url);
  if (!res.success) throw new Error(res.error?.message || "Failed to load students");
  return res.data;
}

export async function getStudent(studentId: string): Promise<Student> {
  const res = await apiFetchWithAuth<ApiEnvelope<Student>>(`/students/${studentId}`);
  if (!res.success) throw new Error(res.error?.message || "Failed to load student");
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
  return `${API_BASE}/students/bulk/template`;
}
