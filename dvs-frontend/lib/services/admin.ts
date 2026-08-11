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
  status: "pending" | "approved" | "suspended";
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

export async function approveInstitution(institutionId: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}/approve`, { method: "POST" });
  if (!res.success) throw new Error(res.error?.message || "Failed to approve institution");
}

export async function rejectInstitution(institutionId: string, reason: string = ""): Promise<void> {
  const params = reason.trim() ? `?reason=${encodeURIComponent(reason.trim())}` : "";
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}/reject${params}`, { method: "POST" });
  if (!res.success) throw new Error(res.error?.message || "Failed to reject institution");
}

export async function suspendInstitution(institutionId: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/institutions/${institutionId}/suspend`, { method: "POST" });
  if (!res.success) throw new Error(res.error?.message || "Failed to suspend institution");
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

export async function listAuditLogs(limit = 50, offset = 0): Promise<AuditLogPage> {
  const res = await apiFetchWithAuth<ApiEnvelope<AuditLogPage>>(`/admin/audit-logs?limit=${limit}&offset=${offset}`);
  if (!res.success) throw new Error(res.error?.message || "Failed to load audit logs");
  return res.data;
}

export type SecurityAlerts = {
  period_start: string;
  failed_logins_today: number;
  login_blocks_today: number;
  tampered_verifications_today: number;
  not_found_verifications_today: number;
  open_disputes: number;
  audit_chain: { status: string; checked: number; message: string; broken_at_id?: number };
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
