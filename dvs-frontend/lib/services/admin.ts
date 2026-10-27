import { apiFetchWithAuth } from "@/lib/api";
import type { UserRole } from "@/lib/services/auth";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code: string } | null;
  request_id?: string | null;
};

export type InstitutionRecord = {
  id: string;
  name: string;
  code: string;
  official_email: string;
  status: "pending" | "approved" | "suspended" | "needs_info" | "archived";
  registration_number?: string | null;
  phone_number?: string | null;
  physical_address?: string | null;
  applicant_name?: string | null;
  applicant_role?: string | null;
  institution_type?: string | null;
  accreditation_body?: string | null;
  website?: string | null;
  has_accreditation_file?: boolean;
  accreditation_file_name?: string | null;
  created_at: string;
};

export type InstitutionUserCreateRequest = {
  institution_id: string;
  email: string;
  password: string;
  role: Exclude<UserRole, "super_admin">;
};

export type InstitutionUserCreateResult = {
  status: string;
  email: string;
  role: string;
};

export type AuditLogRecord = {
  id: number;
  actor_user_id: string | null;
  actor_role: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata_json: string | null;
  created_at: string;
  chain_hash: string | null;
};

export async function listPendingInstitutions(): Promise<InstitutionRecord[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionRecord[]>>("/admin/institutions/pending");
  if (!res.success) throw new Error(res.error?.message || "Failed to load pending institutions");
  return res.data;
}

export async function listApprovedInstitutions(): Promise<InstitutionRecord[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionRecord[]>>("/admin/institutions/approved");
  if (!res.success) throw new Error(res.error?.message || "Failed to load approved institutions");
  return res.data;
}

export async function listSuspendedInstitutions(): Promise<InstitutionRecord[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionRecord[]>>("/admin/institutions/suspended");
  if (!res.success) throw new Error(res.error?.message || "Failed to load suspended institutions");
  return res.data;
}

export async function listArchivedInstitutions(): Promise<InstitutionRecord[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionRecord[]>>("/admin/institutions/archived");
  if (!res.success) throw new Error(res.error?.message || "Failed to load archived institutions");
  return res.data;
}

export type VerificationChecklistPayload = {
  reg_num_verified?: boolean;
  phone_independently_verified?: boolean;
  web_presence_verified?: boolean;
  email_domain_verified?: boolean;
  verification_notes?: string;
};

export async function approveInstitution(institutionId: string, checklist?: VerificationChecklistPayload): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(checklist || {}),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to approve institution");
}

export async function requestMoreInfoInstitution(institutionId: string, message: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}/request-more-info`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to request more info");
}

export async function rejectInstitution(institutionId: string, reason: string = ""): Promise<void> {
  const params = reason.trim() ? `?reason=${encodeURIComponent(reason.trim())}` : "";
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}/reject${params}`, { method: "POST" });
  if (!res.success) throw new Error(res.error?.message || "Failed to reject institution");
}

export async function archiveInstitution(institutionId: string, reason: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}/archive`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: reason.trim() }),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to archive institution");
}

export async function suspendInstitution(institutionId: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}/suspend`, { method: "POST" });
  if (!res.success) throw new Error(res.error?.message || "Failed to suspend institution");
}

export async function restoreInstitution(institutionId: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}/restore`, { method: "POST" });
  if (!res.success) throw new Error(res.error?.message || "Failed to restore institution");
}

export async function reactivateInstitution(institutionId: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}/reactivate`, { method: "POST" });
  if (!res.success) throw new Error(res.error?.message || "Failed to reactivate institution");
}

export async function deleteInstitution(institutionId: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}`, { method: "DELETE" });
  if (!res.success) throw new Error(res.error?.message || "Failed to delete institution");
}

export async function createInstitutionUser(payload: InstitutionUserCreateRequest): Promise<InstitutionUserCreateResult> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionUserCreateResult>>("/admin/users/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to create institution user");
  return res.data;
}

export type AuditLogPage = {
  total: number;
  limit: number;
  offset: number;
  items: AuditLogRecord[];
};

export type AuditLogFilters = {
  institution_id?: string;
  action?: string;
};

/** Query-string fragment ("a=1&b=2", no leading "?") shared by the audit list and CSV export. */
export function auditFilterQuery(filters: AuditLogFilters = {}): string {
  const params = new URLSearchParams();
  if (filters.institution_id) params.set("institution_id", filters.institution_id);
  if (filters.action) params.set("action", filters.action);
  return params.toString();
}

export async function listAuditLogs(limit = 50, offset = 0, filters: AuditLogFilters = {}): Promise<AuditLogPage> {
  const extra = auditFilterQuery(filters);
  const res = await apiFetchWithAuth<ApiEnvelope<AuditLogPage>>(
    `/admin/audit-logs?limit=${limit}&offset=${offset}${extra ? `&${extra}` : ""}`,
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to load audit logs");
  return res.data;
}

export async function listAuditActions(): Promise<string[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<string[]>>("/admin/audit-logs/actions");
  if (!res.success) throw new Error(res.error?.message || "Failed to load audit actions");
  return res.data;
}

export async function listAllInstitutions(): Promise<InstitutionRecord[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionRecord[]>>("/admin/institutions/all");
  if (!res.success) throw new Error(res.error?.message || "Failed to load institutions");
  return res.data;
}

export type SecurityAlerts = {
  period_start: string;
  failed_logins_today: number;
  login_blocks_today: number;
  tampered_verifications_today: number;
  not_found_verifications_today: number;
  open_disputes: number;
  audit_chain: import("@/lib/audit-chain-ui").AuditChainPayload;
};

export async function fetchSecurityAlerts(): Promise<SecurityAlerts> {
  const res = await apiFetchWithAuth<ApiEnvelope<SecurityAlerts>>("/admin/security-alerts");
  if (!res.success) throw new Error(res.error?.message || "Failed to load security alerts");
  return res.data;
}

export async function verifyAuditChain(): Promise<SecurityAlerts["audit_chain"]> {
  const res = await apiFetchWithAuth<ApiEnvelope<SecurityAlerts["audit_chain"]>>("/admin/audit-logs/verify-chain");
  if (!res.success) throw new Error(res.error?.message || "Chain verification failed");
  return res.data;
}

export type AdminGlobalDocumentItem = {
  id: string;
  public_document_id: string;
  institution_id: string;
  institution_name: string;
  holder_name: string;
  document_type: string;
  department: string;
  issue_year: number;
  grade_class: string | null;
  status: string;
  student_id: string | null;
  has_source_file: boolean;
  institution_status: string;
  revoke_reason: string | null;
  created_at: string;
};

export type AdminGlobalDocumentsPage = {
  total: number;
  limit: number;
  offset: number;
  items: AdminGlobalDocumentItem[];
};

export async function listAdminGlobalDocuments(options: {
  search?: string;
  institution_id?: string;
  status?: string;
  document_type?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<AdminGlobalDocumentsPage> {
  const params = new URLSearchParams();
  if (options.search?.trim()) params.set("search", options.search.trim());
  if (options.institution_id) params.set("institution_id", options.institution_id);
  if (options.status) params.set("status", options.status);
  if (options.document_type) params.set("document_type", options.document_type);
  params.set("limit", String(options.limit ?? 50));
  params.set("offset", String(options.offset ?? 0));

  const res = await apiFetchWithAuth<ApiEnvelope<AdminGlobalDocumentsPage>>(`/admin/documents?${params.toString()}`);
  if (!res.success) throw new Error(res.error?.message || "Failed to load global documents");
  return res.data;
}

export type AdminPaymentInstitutionItem = {
  id: string;
  name: string;
  code: string;
  official_email: string;
  status: string;
  billing_status: string;
  paid_status: string;
  selected_tier: string;
  trial_start_date: string | null;
  trial_end_date: string | null;
  days_remaining: number | null;
  trial_doc_quota: number;
  docs_issued_count: number;
  payment_method: string | null;
  momo_transaction_reference: string | null;
  payment_claim_reference?: string | null;
  payment_claim_payer_name?: string | null;
  payment_claim_note?: string | null;
  payment_claim_submitted_at?: string | null;
  payment_rejection_reason?: string | null;
  last_payment_date: string | null;
  trial_paused: boolean;
  created_at: string;
};

export async function listAdminInstitutionPayments(): Promise<AdminPaymentInstitutionItem[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ items: AdminPaymentInstitutionItem[]; total: number }>>("/admin/payments/institutions");
  if (!res.success) throw new Error(res.error?.message || "Failed to load payment institutions");
  return res.data.items;
}

export async function confirmAdminPayment(payload: {
  institution_id: string;
  momo_transaction_reference: string;
  payment_method?: string;
  notes?: string;
}): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<unknown>>("/admin/payments/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to confirm payment");
}

export async function pauseAdminTrial(institution_id: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<unknown>>("/admin/payments/pause-trial", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ institution_id }),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to pause trial");
}

export async function resumeAdminTrial(institutionId: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<unknown>>("/admin/payments/resume-trial", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ institution_id: institutionId }),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to resume trial");
}

export async function extendAdminTrial(institutionId: string, extraDays: number, reason: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<unknown>>("/admin/payments/extend-trial", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ institution_id: institutionId, extra_days: extraDays, reason }),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to extend trial");
}

export async function adminResetUserPassword(userId: string, newPassword: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<unknown>>(`/admin/users/${userId}/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ new_password: newPassword }),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to reset password");
}

export async function adminRevokeDocument(publicDocumentId: string, reason: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<unknown>>(`/admin/documents/${encodeURIComponent(publicDocumentId)}/revoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to revoke document");
}

export async function adminForceApproveDocument(publicDocumentId: string, reason: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<unknown>>(`/admin/documents/${encodeURIComponent(publicDocumentId)}/force-approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to force-approve document");
}

export type InstitutionAnalytics = {
  total_institutions: number;
  institutions: {
    institution_id: string;
    name: string;
    code: string;
    status: string;
    total_documents: number;
    active_documents: number;
    pending_documents: number;
    revoked_documents: number;
    disputed_documents: number;
    total_students: number;
    total_staff: number;
  }[];
  trends: { issuance_30d: { date: string; count: number }[]; verifications_30d: { date: string; count: number }[] };
};

/** One row per institution, and the platform's 30-day issuance and verification trend. */
export async function getInstitutionAnalytics(): Promise<InstitutionAnalytics> {
  const res = await apiFetchWithAuth<{ success: boolean; data: InstitutionAnalytics; error?: { message: string } | null }>("/admin/institutions/analytics");
  if (!res.success) throw new Error(res.error?.message || "Could not load the institution figures");
  return res.data;
}
