import { apiFetchWithAuth, resolveApiBase } from "@/lib/api";
import type { ApiEnvelope, Paginated } from "@/lib/api-types";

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

export async function listInstitutionAuditLogs(limit = 50, offset = 0): Promise<InstitutionAuditLogPage> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionAuditLogPage>>(
    `/documents/audit-logs?limit=${limit}&offset=${offset}`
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
