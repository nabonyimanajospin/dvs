import { apiFetch, apiFetchWithAuth, resolveApiBase } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { notifyStudentAuthChanged } from "@/lib/student-auth";

export type StudentProfile = {
  id: string;
  student_number: string;
  full_name: string;
  institution_name: string;
  program: string;
  department?: string;
  level?: string;
  enrollment_year?: number;
  graduation_year?: number;
};

export type StudentMeResponse = {
  email: string;
  role: string;
  profiles: StudentProfile[];
};

export type StudentDocument = {
  public_document_id: string;
  holder_name: string;
  document_type: string;
  department: string;
  issue_year: number;
  grade_class: string | null;
  status: string;
  institution_name: string;
  evidence_type: string;
  expires_at: string | null;
  has_pdf: boolean;
};

let studentCache: { email: string; profiles: StudentProfile[] } | null = null;

export function clearStudentCache() {
  studentCache = null;
}

export async function fetchStudentSessionFresh(): Promise<StudentMeResponse | null> {
  clearStudentCache();
  try {
    return await getStudentMe();
  } catch {
    clearStudentCache();
    return null;
  }
}

export async function requestStudentOtp(email: string): Promise<boolean> {
  const res = await apiFetch<ApiEnvelope<{ otp_requested: boolean }>>("/student-portal/otp/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return res.success && res.data.otp_requested;
}

export async function verifyStudentOtp(email: string, code: string): Promise<StudentMeResponse> {
  const res = await apiFetch<ApiEnvelope<StudentMeResponse>>("/student-portal/otp/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, code }),
  });

  if (!res.success) {
    throw new Error(res.error?.message || "Verification failed");
  }

  studentCache = { email: res.data.email, profiles: res.data.profiles };
  notifyStudentAuthChanged();
  return res.data;
}

export async function getStudentMe(): Promise<StudentMeResponse> {
  const res = await apiFetchWithAuth<ApiEnvelope<StudentMeResponse>>("/student-portal/me");
  if (!res.success) {
    throw new Error(res.error?.message || "Failed to load student profile");
  }
  studentCache = { email: res.data.email, profiles: res.data.profiles };
  return res.data;
}

export async function resolveStudentSession(): Promise<StudentMeResponse | null> {
  if (studentCache) {
    return { email: studentCache.email, role: "student", profiles: studentCache.profiles };
  }
  try {
    return await getStudentMe();
  } catch {
    clearStudentCache();
    return null;
  }
}

export async function getStudentDocuments(): Promise<StudentDocument[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<StudentDocument[]>>("/student-portal/documents");
  if (!res.success) {
    throw new Error(res.error?.message || "Failed to load documents");
  }
  return res.data;
}

export async function disputeStudentDocument(publicDocumentId: string): Promise<boolean> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/student-portal/documents/${encodeURIComponent(publicDocumentId)}/dispute`, {
    method: "POST",
  });
  return res.success && res.data.status === "disputed";
}

export async function logoutStudent(): Promise<boolean> {
  const res = await apiFetch<ApiEnvelope<{ status: string }>>("/student-portal/logout", {
    method: "POST",
  });
  clearStudentCache();
  notifyStudentAuthChanged();
  return res.success;
}

/** Same-origin PDF download for student credentials (uses auth cookies). */
export function studentDocumentPdfUrl(publicDocumentId: string): string {
  return `${resolveApiBase()}/student-portal/documents/${encodeURIComponent(publicDocumentId)}/pdf`;
}
