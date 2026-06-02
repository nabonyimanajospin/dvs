import { apiFetch } from "@/lib/api";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code: string } | null;
  request_id?: string | null;
};

export type AcademicRecordItem = {
  course_code: string | null;
  course_name: string;
  credits: number | null;
  grade: string | null;
  score: number | null;
  semester: string | null;
  academic_year: string | null;
};

export type VerifyData = {
  status: "VERIFIED" | "NOT_FOUND" | "REVOKED" | "EXPIRED" | "DISPUTED" | "TAMPERED" | "RATE_LIMITED";
  reason?: string;
  public_document_id: string;
  holder_name?: string;
  document_type?: string;
  department?: string;
  issue_year?: number;
  grade_class?: string;
  institution_code?: string;
  institution_name?: string;
  stamped_pdf_url?: string;
  file_sha256?: string | null;
  revoked_at?: string;
  expires_at?: string;
  signature_verified?: boolean;
  created_at?: string;
  last_modified_at?: string;
  // Student fields
  student_id?: string | null;
  student_number?: string | null;
  student_program?: string | null;
  student_department?: string | null;
  student_level?: string | null;
  enrollment_year?: number | null;
  graduation_year?: number | null;
  academic_records?: AcademicRecordItem[];
};

export async function verifyDocument(documentId: string): Promise<VerifyData> {
  const res = await apiFetch<ApiEnvelope<VerifyData>>(`/verification/${encodeURIComponent(documentId)}`);

  if (!res.success) {
    throw new Error(res.error?.message || "Verification failed");
  }

  return res.data;
}
