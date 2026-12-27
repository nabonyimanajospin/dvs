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

type StudentDocumentsPage = {
  documents: StudentDocument[];
  pagination?: { total: number; limit: number; offset: number; has_more: boolean };
};

/** The server sends documents a page at a time. An older plain list is still understood. */
export function readStudentDocumentsPage(data: unknown): { documents: StudentDocument[]; hasMore: boolean } {
  if (Array.isArray(data)) return { documents: data as StudentDocument[], hasMore: false };
  const page = (data ?? {}) as Partial<StudentDocumentsPage>;
  return { documents: Array.isArray(page.documents) ? page.documents : [], hasMore: Boolean(page.pagination?.has_more) };
}

const STUDENT_PAGE_SIZE = 100;
const STUDENT_MAX_PAGES = 10; // 1,000 documents is far beyond any one holder; this only guards against a loop

export async function getStudentDocuments(): Promise<StudentDocument[]> {
  const all: StudentDocument[] = [];
  for (let page = 0; page < STUDENT_MAX_PAGES; page += 1) {
    const res = await apiFetchWithAuth<ApiEnvelope<unknown>>(`/student-portal/documents?limit=${STUDENT_PAGE_SIZE}&offset=${page * STUDENT_PAGE_SIZE}`);
    if (!res.success) {
      throw new Error(res.error?.message || "Failed to load documents");
    }
    const { documents, hasMore } = readStudentDocumentsPage(res.data);
    all.push(...documents);
    if (!hasMore || documents.length === 0) break;
  }
  return all;
}

export type StudentCheck = { id: number; document_id: string; outcome: string; checked_at: string };

/** The latest times anyone checked one of the holder's documents. */
export async function getRecentChecks(limit = 5): Promise<{ total: number; items: StudentCheck[] }> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ total: number; items: StudentCheck[] }>>(`/student-portal/verifications?limit=${limit}`);
  if (!res.success) throw new Error(res.error?.message || "Failed to load checks");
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
