import { EMPTY_LOG_FILTERS, logFilterParams, type LogFilterValues } from "@/lib/log-filters";
import { apiFetchWithAuth, resolveApiBase } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";

type RegisterDocumentResult = {
  public_document_id: string;
  qr_public_url?: string;
  stamped_pdf_url?: string;
  has_source_file?: boolean;
  verification_pin?: string | null;
  status?: string;
};

export type DocumentListItem = {
  id: string;
  public_document_id: string;
  holder_name: string;
  document_type: string;
  department: string;
  issue_year: number;
  grade_class: string | null;
  status: "active" | "revoked" | "expired" | "disputed" | "pending_approval";
  created_at: string;
  stamped_pdf_key: string | null;
  student_id?: string | null;
  has_source_file?: boolean;
};

export async function linkDocumentStudent(publicDocumentId: string, studentId: string | null): Promise<DocumentListItem> {
  const res = await apiFetchWithAuth<ApiEnvelope<DocumentListItem>>(
    `/documents/${encodeURIComponent(publicDocumentId)}/student`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ student_id: studentId }),
    }
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to link student to document");
  return res.data;
}




export type DocumentListPage = {
  total: number;
  limit: number;
  offset: number;
  items: DocumentListItem[];
};

export type BulkRegisteredItem = {
  row: number;
  holder_name: string;
  document_type: string;
  department: string;
  issue_year: number;
  grade_class: string | null;
  public_document_id: string;
  pdf_filename?: string;
  qr_public_url: string | null;
  status: string;
};

export type BulkResult = {
  total: number;
  registered_count: number;
  failed_count: number;
  registered: BulkRegisteredItem[];
  failed: { row: number; error: string }[];
  matched_students: number;
  new_students: number;
};

export async function registerDocument(form: FormData): Promise<RegisterDocumentResult> {
  const res = await apiFetchWithAuth<ApiEnvelope<RegisterDocumentResult>>("/documents", {
    method: "POST",
    body: form,
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to register document");
  return res.data;
}

type DocumentListOptions = {
  search?: string;
  status?: DocumentListItem["status"];
  student_id?: string;
  limit?: number;
  offset?: number;
};

export async function listDocumentPage(options: DocumentListOptions = {}): Promise<DocumentListPage> {
  const params = new URLSearchParams();
  if (options.search?.trim()) params.set("search", options.search.trim());
  if (options.status) params.set("status", options.status);
  if (options.student_id) params.set("student_id", options.student_id);
  params.set("limit", String(options.limit ?? 50));
  params.set("offset", String(options.offset ?? 0));

  const res = await apiFetchWithAuth<ApiEnvelope<DocumentListPage>>(`/documents?${params.toString()}`);
  if (!res.success) throw new Error(res.error?.message || "Failed to load documents");
  return res.data;
}

export async function listDocuments(search?: string): Promise<DocumentListItem[]> {
  const page = await listDocumentPage({ search, limit: 50, offset: 0 });
  return page.items;
}

export type CertificateAlternative = {
  student_number: string;
  full_name: string;
  email: string | null;
  confidence: number;
  reason: string;
};

export type CertificateProposal = {
  filename: string;
  sha256: string;
  extracted_name: string | null;
  extracted_student_number: string | null;
  document_type: string;
  document_type_label: string;
  decision: string;
  confidence: number;
  student_number: string | null;
  student_name: string | null;
  student_email: string | null;
  reason: string;
  alternatives: CertificateAlternative[];
};

export type CertificateStudent = {
  student_number: string;
  full_name: string;
  email: string | null;
  department: string | null;
};

export type CertificateMatchResult = {
  proposals: CertificateProposal[];
  students: CertificateStudent[];
};

export async function matchCertificates(
  pdfFiles: File[],
  pdfZip?: File | null,
  studentIds: string[] = [],
): Promise<CertificateMatchResult> {
  const form = new FormData();
  for (const file of pdfFiles) form.append("pdf_files", file);
  if (pdfZip) form.append("pdf_zip", pdfZip);
  if (studentIds.length) form.append("student_ids", studentIds.join(","));
  const res = await apiFetchWithAuth<ApiEnvelope<CertificateMatchResult>>("/documents/bulk/match", {
    method: "POST",
    body: form,
  });
  if (!res.success) throw new Error(res.error?.message || "The certificates could not be read");
  return res.data;
}

export async function registerMatchedCertificates(
  pdfFiles: File[],
  assignments: { filename: string; student_number: string; document_type: string; qr_position?: string }[],
  pdfZip?: File | null,
): Promise<BulkResult> {
  const form = new FormData();
  form.append("assignments", JSON.stringify(assignments));
  form.append("terms_agreed", "true");
  for (const file of pdfFiles) form.append("pdf_files", file);
  if (pdfZip) form.append("pdf_zip", pdfZip);
  const res = await apiFetchWithAuth<ApiEnvelope<BulkResult>>("/documents/bulk/register-matched", {
    method: "POST",
    body: form,
  });
  if (!res.success) throw new Error(res.error?.message || "The batch could not be registered");
  return res.data;
}

export async function downloadStampedDocumentsZip(publicDocumentIds: string[]): Promise<Blob> {
  const res = await fetch(`${resolveApiBase()}/documents/bulk/download-stamped-zip`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ public_document_ids: publicDocumentIds }),
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData?.error?.message || errData?.detail || "Could not download stamped ZIP archive");
  }
  return await res.blob();
}

export async function bulkRegisterDocuments(
  csvFile: File,
  pdfZip: File,
  termsAgreed = false,
  dryRun = false,
  createMissingStudents = true,
): Promise<BulkResult> {
  const form = new FormData();
  form.append("csv_file", csvFile);
  form.append("pdf_zip", pdfZip);
  form.append("terms_agreed", termsAgreed ? "true" : "false");
  form.append("dry_run", dryRun ? "true" : "false");
  form.append("create_missing_students", createMissingStudents ? "true" : "false");
  const res = await apiFetchWithAuth<ApiEnvelope<BulkResult>>("/documents/bulk", {
    method: "POST",
    body: form,
  });
  if (!res.success) throw new Error(res.error?.message || "Bulk registration failed");
  return res.data;
}

export function getBulkTemplateUrl(): string {
  return `${resolveApiBase()}/documents/bulk/template`;
}

export type InstitutionAuditLogRecord = {
  id: number;
  actor_role: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata_json: string | null;
  created_at: string;
  chain_hash: string | null;
};

export type InstitutionAuditLogPage = {
  total: number;
  limit: number;
  offset: number;
  items: InstitutionAuditLogRecord[];
};

export async function listInstitutionAuditLogs(
  limit = 50,
  offset = 0,
  filters: LogFilterValues = EMPTY_LOG_FILTERS,
): Promise<InstitutionAuditLogPage> {
  const params = logFilterParams({ ...filters, outcome: "" }); // the audit log has no "result" filter
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionAuditLogPage>>(
    `/documents/audit-logs?${params.toString()}`
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to load audit logs");
  return res.data;
}

export async function approveDocument(publicDocumentId: string): Promise<{ status: string }> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
    `/documents/${encodeURIComponent(publicDocumentId)}/approve`,
    { method: "POST" },
  );
  if (!res.success) throw new Error(res.error?.message || "Approval failed");
  return res.data;
}

export async function attachDocumentPdf(publicDocumentId: string, file: File): Promise<RegisterDocumentResult> {
  const form = new FormData();
  form.append("source_file", file);
  const res = await apiFetchWithAuth<ApiEnvelope<RegisterDocumentResult>>(
    `/documents/${encodeURIComponent(publicDocumentId)}/source-file`,
    { method: "POST", body: form },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to attach PDF");
  return res.data;
}

export type BulkApproveResult = {
  total: number;
  approved_count: number;
  failed_count: number;
  approved: { public_document_id: string; holder_name: string; status: string }[];
  failed: { public_document_id: string; error: string }[];
};

export async function approveDocumentsBulk(publicDocumentIds: string[]): Promise<BulkApproveResult> {
  const res = await apiFetchWithAuth<ApiEnvelope<BulkApproveResult>>("/documents/approve-bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ public_document_ids: publicDocumentIds }),
  });
  if (!res.success) throw new Error(res.error?.message || "Bulk approval failed");
  return res.data;
}

export async function revokeDocument(publicDocumentId: string, reason: string): Promise<{ status: string }> {
  const form = new FormData();
  form.append("reason", reason.trim());
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
    `/documents/${encodeURIComponent(publicDocumentId)}/revoke`,
    { method: "POST", body: form },
  );
  if (!res.success) throw new Error(res.error?.message || "Revoke failed");
  return res.data;
}

export function getInstitutionAuditLogExportUrl(): string {
  return `${resolveApiBase()}/documents/audit-logs/export`;
}


export type DocumentHistory = {
  document: {
    public_document_id: string;
    holder_name: string;
    document_type: string;
    department: string;
    issue_year: number;
    grade_class: string | null;
    status: string;
    created_at: string;
    expires_at: string | null;
    revoke_reason: string | null;
    is_signed: boolean;
    has_stamped_pdf: boolean;
    student_number: string | null;
  };
  timeline: { at: string; label: string; by: string; note: string | null }[];
  checks: { total: number; last_checked_at: string | null; by_outcome: Record<string, number> };
};

export async function getDocumentHistory(publicDocumentId: string): Promise<DocumentHistory> {
  const res = await apiFetchWithAuth<ApiEnvelope<DocumentHistory>>(
    `/documents/${encodeURIComponent(publicDocumentId)}/history`,
  );
  if (!res.success) throw new Error(res.error?.message || "Could not load this document");
  return res.data;
}

/** The page that shows one document and its history. */
export function documentPageHref(publicDocumentId: string): string {
  return `/dashboard/documents/view?id=${encodeURIComponent(publicDocumentId)}`;
}
