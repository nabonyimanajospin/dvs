import { apiFetchWithAuth, resolveApiBase } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";

export type MatchCounts = {
  certificates: number;
  matched: number;
  need_confirming: number;
  need_person: number;
  left_out: number;
  /** Of the people chosen for a document that is still to be registered. */
  matched_with_email: number;
  matched_without_email: number;
  /** Already issued from this batch. */
  registered?: number;
};

export type BatchSummary = {
  id: string;
  name: string;
  status: string;
  version: number;
  expires_at: string | null;
  created_at: string | null;
  match_counts?: MatchCounts;
};

export type BatchConflict = {
  line: number | null;
  code: string | null;
  message: string | null;
};

export type BatchDetail = BatchSummary & {
  default_document_type: string;
  default_department: string;
  default_issue_year: number;
  default_grade_class: string | null;
  notify_holders: boolean;
  holders_with_email: number;
  holders_without_email: number;
  will_email: number;
  department_warning: string | null;
  analysis_error: string | null;
  upload_notices: { filename: string; reason: string }[];
  recipient_count: number;
  conflict_count: number;
  conflicts: BatchConflict[];
  match_counts: MatchCounts;
};

export type BatchCandidate = {
  id: string;
  full_name: string;
  student_number: string | null;
};

export type BatchItem = {
  id: string;
  file_id: string;
  filename: string;
  text_status: string;
  recipient_id?: string | null;
  recipient_name: string | null;
  student_number: string | null;
  document_type: string;
  department: string;
  grade_class: string | null;
  issue_year: number;
  match_status: string;
  reason: string;
  detail: string | null;
  candidates?: BatchCandidate[];
  warnings: string[];
  registered?: boolean;
};

export type BulkRegistrationResult = {
  total: number;
  registered_count: number;
  failed_count: number;
  registered: Array<{
    id?: string;
    public_document_id: string;
    holder_name: string;
    pdf_filename: string;
    status: string;
    verification_pin?: string | null;
  }>;
  failed: Array<{ row: number; error: string; filename?: string; holder_name?: string }>;
};

export type BatchItemUpdatePayload = {
  recipient_id?: string | null;
  /** Anyone on the student register, also when they are not on this batch's list. */
  student_id?: string;
  document_type?: string;
  match_status?: string;
  department?: string;
  grade_class?: string | null;
  issue_year?: number;
  evidence_type?: string;
};

type RecipientUpload = {
  accepted: number;
  problems: { line: number; code: string; message: string }[];
  version: number;
  status: string;
  analysis_started: boolean;
};

type FileUpload = {
  accepted: { id: string; filename: string }[];
  skipped: { filename: string; reason: string }[];
  version: number;
  status: string;
  analysis_started: boolean;
};

async function unwrap<T>(path: string, init?: RequestInit, fallback = "The batch could not be saved."): Promise<T> {
  const res = await apiFetchWithAuth<ApiEnvelope<T>>(path, init);
  if (!res.success) throw new Error(res.error?.message || fallback);
  return res.data;
}

export function listBatches(): Promise<{ batches: BatchSummary[] }> {
  return unwrap("/batches");
}

export function getBatch(batchId: string): Promise<BatchDetail> {
  return unwrap(`/batches/${batchId}`);
}

export function createBatch(body: {
  name: string;
  default_document_type: string;
  default_department: string;
  default_issue_year: number;
  notify_holders: boolean;
}): Promise<BatchDetail> {
  return unwrap("/batches", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function updateBatch(
  batchId: string,
  body: { expected_version: number; notify_holders?: boolean },
): Promise<BatchDetail> {
  return unwrap(`/batches/${batchId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** The list of people: a CSV file, or the ids of people on the student register. */
export function uploadBatchRecipients(batchId: string, list: File | string[], expectedVersion: number): Promise<RecipientUpload> {
  const body = new FormData();
  if (Array.isArray(list)) body.append("student_ids", list.join(","));
  else body.append("file", list);
  body.append("expected_version", String(expectedVersion));
  return unwrap(`/batches/${batchId}/recipients`, { method: "POST", body });
}

export function uploadBatchFiles(batchId: string, files: File[], expectedVersion: number): Promise<FileUpload> {
  const body = new FormData();
  for (const file of files) body.append("files", file);
  body.append("expected_version", String(expectedVersion));
  return unwrap(`/batches/${batchId}/files`, { method: "POST", body });
}

export function listBatchItems(
  batchId: string,
  query: { status?: string; q?: string; limit?: number; offset?: number } = {},
): Promise<{ total: number; limit: number; offset: number; counts: MatchCounts; items: BatchItem[] }> {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.q) params.set("q", query.q);
  if (query.limit) params.set("limit", String(query.limit));
  if (query.offset) params.set("offset", String(query.offset));
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return unwrap(`/batches/${batchId}/items${suffix}`);
}

export function cancelBatch(batchId: string): Promise<BatchDetail> {
  return unwrap(`/batches/${batchId}/cancel`, { method: "POST" });
}

export async function waitForBatch(batchId: string): Promise<BatchDetail> {
  // Up to ten minutes: 500 scans take longer than one.
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const batch = await getBatch(batchId);
    if (batch.status !== "analyzing") return batch;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return getBatch(batchId);
}

export function updateBatchItem(
  batchId: string,
  itemId: string,
  payload: BatchItemUpdatePayload,
): Promise<{ item: BatchItem; counts: MatchCounts }> {
  return unwrap(`/batches/${batchId}/items/${itemId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function registerBatch(
  batchId: string,
  termsAgreed: boolean = true,
  qrPosition: string = "bottom_right",
  createPins: boolean = false,
): Promise<BulkRegistrationResult> {
  return unwrap(`/batches/${batchId}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ terms_agreed: termsAgreed, qr_position: qrPosition, create_pins: createPins }),
  });
}

export function getBatchDownloadZipUrl(batchId: string): string {
  return `${resolveApiBase()}/batches/${batchId}/download-zip`;
}
