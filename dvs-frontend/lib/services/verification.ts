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
  institution_logo_url?: string | null;
  institution_website?: string | null;
  institution_email?: string | null;
  holder_label?: string | null;
  stamped_pdf_url?: string;
  file_sha256?: string | null;
  revoked_at?: string;
  expires_at?: string;
  signature_verified?: boolean;
  created_at?: string;
  last_modified_at?: string;
  // Evidence type and metadata
  evidence_type?: string | null;
  document_metadata?: Record<string, unknown> | null;
  membership_status?: string | null;
  clearance_status?: string | null;
  // Confidence indicators
  has_pdf?: boolean | null;
  has_academic_records?: boolean | null;
  // Student fields
  student_id?: string | null;
  student_number?: string | null;
  student_program?: string | null;
  student_department?: string | null;
  student_level?: string | null;
  enrollment_year?: number | null;
  graduation_year?: number | null;
  academic_records?: AcademicRecordItem[];
  details_locked?: boolean | null;
};

export async function verifyDocument(documentId: string, pin?: string): Promise<VerifyData> {
  let url = `/verification/${encodeURIComponent(documentId)}`;
  if (pin) {
    url += `?pin=${encodeURIComponent(pin)}`;
  }
  const res = await apiFetch<ApiEnvelope<VerifyData>>(url);

  if (!res.success) {
    throw new Error(res.error?.message || "Verification failed");
  }

  return res.data;
}
