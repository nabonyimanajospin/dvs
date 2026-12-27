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
  status: "VERIFIED" | "NOT_FOUND" | "REVOKED" | "REPLACED" | "EXPIRED" | "DISPUTED" | "TAMPERED" | "PRINT_COPY" | "RATE_LIMITED" | "STORAGE_UNAVAILABLE" | "ISSUER_SUSPENDED" | "ISSUER_ARCHIVED" | "KEY_REVOKED";
  reason?: string;
  archive_reason?: string | null;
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
  otp_available?: boolean | null;
  pin_available?: boolean | null;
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
  department_mismatch?: boolean;
  /** REPLACED: the corrected document that now counts instead of this one. */
  replaced_by?: string | null;
  /** An uploaded file that names a real document but is not the issued file (edited, or only re-saved). */
  file_differs?: boolean | null;
  /** PRINT_COPY: the documents joined in a print copy, each checked by its own number. */
  document_ids?: string[] | null;
};

/** How the verifier started the check, so the institution can see how its documents are checked. */
export type VerifyVia = "id" | "qr" | "link";

/** The page address for checking a document, saying how the check was started. */
export function verifyHref(documentId: string, via: VerifyVia): string {
  return `/verify/${encodeURIComponent(documentId)}?via=${via}`;
}

export async function verifyDocument(
  documentId: string,
  pin?: string,
  signal?: AbortSignal,
  via?: VerifyVia
): Promise<VerifyData> {
  const id = encodeURIComponent(documentId);
  const query = via ? `?via=${via}` : "";
  const res = pin
    ? await apiFetch<ApiEnvelope<VerifyData>>(`/verification/${id}/pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
        signal,
      })
    : await apiFetch<ApiEnvelope<VerifyData>>(`/verification/${id}${query}`, { signal });

  if (!res.success) {
    throw new Error(res.error?.message || "Verification failed");
  }

  return res.data;
}

export async function requestDocumentOtp(documentId: string): Promise<{ otp_requested: boolean; challenge_id: string }> {
  const res = await apiFetch<ApiEnvelope<{ otp_requested: boolean; challenge_id: string }>>(
    `/verification/${encodeURIComponent(documentId)}/otp/request`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    }
  );

  if (!res.success) {
    throw new Error(res.error?.message || "OTP request failed");
  }

  return res.data;
}

export async function verifyDocumentOtp(documentId: string, code: string, challengeId: string): Promise<VerifyData> {
  const res = await apiFetch<ApiEnvelope<VerifyData>>(
    `/verification/${encodeURIComponent(documentId)}/otp/verify`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, challenge_id: challengeId }),
    }
  );

  if (!res.success) {
    throw new Error(res.error?.message || "OTP verification failed");
  }

  return res.data;
}

/** The answer about a paper: the name, and the grade when one was asked. `gradeMatches` is null when the grade
 * was not answered (the name did not match, or the record has no grade). */
export type PaperCheck = { matches: boolean; gradeMatches?: boolean | null };

/** Do the name, and the grade if given, printed on a paper match the official record? Yes or no; the record is never shown. */
export async function confirmPaper(documentId: string, name: string, grade?: string): Promise<PaperCheck> {
  const res = await apiFetch<ApiEnvelope<{ matches: boolean; grade_matches?: boolean | null }>>(
    `/verification/${encodeURIComponent(documentId)}/confirm-holder`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(grade ? { name, grade } : { name }),
    },
  );
  if (!res.success) throw new Error(res.error?.message || "The check could not be done.");
  return { matches: res.data.matches, gradeMatches: res.data.grade_matches };
}
