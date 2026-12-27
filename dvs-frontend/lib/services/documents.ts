import { EMPTY_LOG_FILTERS, logFilterParams, type LogFilterValues } from "@/lib/log-filters";
import { apiFetchWithAuth, getCsrfToken, resolveApiBase } from "@/lib/api";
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
  /** A registrar has asked for this document to be revoked and an admin has not decided yet. */
  revoke_requested?: boolean;
  /** Issued without an email or a PIN: the holder cannot open the full details until one is added. */
  needs_holder_access?: boolean;
  /** True when the signed-in user submitted this document (a registrar may withdraw their own). */
  created_by_me?: boolean;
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
  /** Set when a PIN was created: the server never shows it again. */
  verification_pin?: string | null;
};

export type BulkResult = {
  total: number;
  registered_count: number;
  failed_count: number;
  registered: BulkRegisteredItem[];
  failed: { row: number; error: string; filename?: string | null; holder_name?: string | null; student_number?: string | null }[];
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
  /** Only documents registered in this period (days as YYYY-MM-DD, both included). */
  date_from?: string;
  date_to?: string;
  /** Only documents that have neither an email nor a PIN. */
  needs_holder_access?: boolean;
};

export async function listDocumentPage(options: DocumentListOptions = {}): Promise<DocumentListPage> {
  const params = new URLSearchParams();
  if (options.search?.trim()) params.set("search", options.search.trim());
  if (options.status) params.set("status", options.status);
  if (options.student_id) params.set("student_id", options.student_id);
  if (options.date_from) params.set("date_from", options.date_from);
  if (options.date_to) params.set("date_to", options.date_to);
  if (options.needs_holder_access) params.set("needs_holder_access", "true");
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
  /** Set when this exact file is already registered: the ID it was registered under. */
  existing_document_id?: string;
};

export type CertificateStudent = {
  id: string;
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
  assignments: {
    filename: string;
    student_number: string;
    document_type: string;
    qr_position?: string;
    shared?: boolean;
    expires_at?: string | null;
    create_pin?: boolean;
  }[],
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
  const csrf = getCsrfToken("/documents/bulk/download-stamped-zip");
  const res = await fetch(`${resolveApiBase()}/documents/bulk/download-stamped-zip`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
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

/**
 * Revoke a document. An institution admin revokes it straight away (`status: "revoked"`); a registrar's call is
 * recorded as a request for an admin to decide (`status: "revoke_requested"`) and the document stays valid.
 */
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

/** An admin rejects a submission waiting for approval; a registrar withdraws their own. Nothing is issued. */
export async function rejectPendingDocument(publicDocumentId: string, reason: string): Promise<{ status: string }> {
  const form = new FormData();
  form.append("reason", reason.trim());
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
    `/documents/${encodeURIComponent(publicDocumentId)}/reject`,
    { method: "POST", body: form },
  );
  if (!res.success) throw new Error(res.error?.message || "Could not remove this submission");
  return res.data;
}

/** The institution decides a holder's dispute: put the document back in force, or keep the revocation. */
export async function decideDispute(
  publicDocumentId: string,
  decision: "reinstate" | "uphold",
  note?: string,
): Promise<{ status: string }> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
    `/documents/${encodeURIComponent(publicDocumentId)}/dispute-decision`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, note: note?.trim() || null }),
    },
  );
  if (!res.success) throw new Error(res.error?.message || "Could not record your decision");
  return res.data;
}

export type RevokeRequest = {
  public_document_id: string;
  holder_name: string;
  document_type: string;
  department: string;
  issue_year: number;
  status: string;
  reason: string | null;
  requested_at: string;
  requested_by_email: string | null;
};

export async function listRevokeRequests(): Promise<RevokeRequest[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ total: number; items: RevokeRequest[] }>>("/documents/revoke-requests");
  if (!res.success) throw new Error(res.error?.message || "Could not load revocation requests");
  return res.data.items;
}

export async function decideRevokeRequest(
  publicDocumentId: string,
  decision: "approve" | "decline",
  note?: string,
): Promise<{ status: string }> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
    `/documents/${encodeURIComponent(publicDocumentId)}/revoke-decision`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, note: note?.trim() || null }),
    },
  );
  if (!res.success) throw new Error(res.error?.message || "Could not record your decision");
  return res.data;
}

export function getInstitutionAuditLogExportUrl(dateFrom?: string, dateTo?: string): string {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  const query = params.toString();
  return `${resolveApiBase()}/documents/audit-logs/export${query ? `?${query}` : ""}`;
}


export type HolderAccess = { email: boolean; pin: boolean; missing: boolean };

/** Give a document without an email a way to be opened. The PIN in the answer is never shown again. */
export async function addHolderAccess(
  publicDocumentId: string,
  change: { holder_email: string } | { create_pin: true },
): Promise<{ access: HolderAccess; verification_pin: string | null }> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ access: HolderAccess; verification_pin: string | null }>>(
    `/documents/${encodeURIComponent(publicDocumentId)}/holder-access`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) },
  );
  if (!res.success) throw new Error(res.error?.message || "Could not save this");
  return res.data;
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
  /** How the holder opens the full details. */
  access?: HolderAccess;
  /** The address the QR code points to. */
  qr: { verify_url: string };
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


/** One certificate with a marked SIMULATION of the QR stamp in the chosen corner. Nothing is saved. */
export async function previewStampOnCertificate(file: File, position: string): Promise<Blob> {
  const form = new FormData();
  form.append("pdf_file", file);
  form.append("position", position);
  const csrf = getCsrfToken("/documents/bulk/stamp-preview");
  const res = await fetch(`${resolveApiBase()}/documents/bulk/stamp-preview`, {
    method: "POST",
    body: form,
    credentials: "include",
    cache: "no-store",
    headers: csrf ? { "X-CSRF-Token": csrf } : undefined,
  });
  if (!res.ok) {
    const problem = await res.json().catch(() => ({}));
    throw new Error(problem?.error?.message || problem?.detail || "This file could not be previewed.");
  }
  return res.blob();
}


export type DocumentAllowance = {
  /** False for registrars: their submissions wait for approval, and the limit applies when an administrator approves. */
  applies: boolean;
  kind: "plan" | "trial" | "none";
  plan_name?: string | null;
  limit: number | null;
  used: number;
  remaining: number | null;
  days_left?: number | null;
  period_ends?: string | null;
  /** When counting began for the current period (the day the plan's payment was confirmed). */
  period_started?: string | null;
  /** Documents issued before that day: they belong to the trial or an earlier plan and are not counted. */
  issued_before_period?: number;
  carried?: number;
  blocked: boolean;
  blocked_reason?: string | null;
};

/** How many more documents this institution may issue now. */
export async function getDocumentAllowance(): Promise<DocumentAllowance> {
  const res = await apiFetchWithAuth<ApiEnvelope<DocumentAllowance>>("/documents/allowance");
  if (!res.success) throw new Error(res.error?.message || "Could not check your document allowance");
  return res.data;
}


export type IntegrityFinding = {
  public_document_id: string;
  holder_name: string;
  document_type: string;
  issue_year: number;
  status: string;
  kind: "tampered" | "unreadable" | "blank";
  reason: string;
};

export type IntegrityResult = {
  total: number;
  offset: number;
  next_offset: number | null;
  checked: number;
  fine: number;
  /** Of the fine ones, how many have no stored file, so only the record and signature were checked. */
  record_only: number;
  tampered: number;
  blank: number;
  unreadable: number;
  findings: IntegrityFinding[];
  checked_at: string;
};

/** Re-check a page of issued documents against their signatures and stored files. Read-only. */
export async function runIntegrityCheck(offset = 0, limit = 100): Promise<IntegrityResult> {
  const res = await apiFetchWithAuth<ApiEnvelope<IntegrityResult>>("/documents/integrity-check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ offset, limit }),
  });
  if (!res.success) throw new Error(res.error?.message || "The check could not be run");
  return res.data;
}


/** The URL of a document's QR image (shown with an <img>, or saved with `download`). */
export function documentQrUrl(publicDocumentId: string, download = false): string {
  return `${resolveApiBase()}/documents/${encodeURIComponent(publicDocumentId)}/qr${download ? "?download=true" : ""}`;
}

/** Draw a fresh QR image, record that it was done, and save the file. */
export async function regenerateDocumentQr(publicDocumentId: string): Promise<void> {
  const path = `/documents/${encodeURIComponent(publicDocumentId)}/qr/regenerate`;
  const res = await fetch(`${resolveApiBase()}${path}`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "X-CSRF-Token": getCsrfToken(path) ?? "" },
  });
  if (!res.ok) {
    const problem = await res.json().catch(() => ({}));
    throw new Error(problem?.error?.message || problem?.detail || "Could not create a fresh QR image.");
  }
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `${publicDocumentId.replace(/[^A-Za-z0-9_-]/g, "_")}_qr.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
