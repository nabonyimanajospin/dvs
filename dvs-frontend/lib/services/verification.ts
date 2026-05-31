import { apiFetch } from "@/lib/api";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code: string } | null;
  request_id?: string | null;
};

export type VerifyData = {
  status: "VERIFIED" | "NOT_FOUND" | "REVOKED" | "EXPIRED" | "DISPUTED" | "TAMPERED" | "RATE_LIMITED";
  reason?: string;
  public_document_id: string;
  holder_name?: string;
  document_type?: string;
  issue_year?: number;
  grade_class?: string;
  institution_code?: string;
  institution_name?: string;
  revoked_at?: string;
  expires_at?: string;
  signature_verified?: boolean;
};

export async function verifyDocument(documentId: string): Promise<VerifyData> {
  const res = await apiFetch<ApiEnvelope<VerifyData>>(`/verification/${encodeURIComponent(documentId)}`);

  if (!res.success) {
    throw new Error(res.error?.message || "Verification failed");
  }

  return res.data;
}
