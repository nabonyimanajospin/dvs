import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";

export type AnnouncementSeverity = "info" | "warning" | "critical";
export type AnnouncementAudience = "institutions" | "public" | "all";
export type Announcement = {
  id: string; title: string; body: string; created_at: string;
  expires_at: string | null; withdrawn_at: string | null;
  severity: AnnouncementSeverity; audience: AnnouncementAudience;
};
export type AnnouncementPage = { items: Announcement[]; total: number; limit: number; offset: number };

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await apiFetchWithAuth<ApiEnvelope<T>>(path, options);
  if (!res.success) throw new Error(res.error?.message || "The request could not be completed.");
  return res.data;
}

export function listAnnouncements(admin = false, offset = 0, signal?: AbortSignal) {
  return request<AnnouncementPage>(`/${admin ? "admin" : "institutions"}/announcements?limit=20&offset=${offset}`, { signal });
}

export function publishAnnouncement(payload: {
  title: string; body: string; expires_at: string | null;
  severity: AnnouncementSeverity; audience: AnnouncementAudience;
}) {
  return request<Announcement>("/admin/announcements", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
}

export function withdrawAnnouncement(id: string) {
  return request<Announcement>(`/admin/announcements/${encodeURIComponent(id)}/withdraw`, { method: "POST" });
}

export type SupportView = {
  institution_id: string; institution_name: string; read_only: boolean; captured_at: string; blockers: string[];
  settings: { holder_label: string; has_students: boolean; has_courses: boolean; has_grades: boolean; default_evidence_type: string; allow_public_pdf: boolean };
  billing: { status: string; payment_status: string; selected_tier: string | null; plan: string | null; is_comped: boolean; period_end: string | null; comp_end: string | null; trial_end: string | null; trial_paused: boolean; documents_issued: number; trial_quota: number };
  document_counts: Record<string, number>;
  recent_documents: { id: string; holder_name: string; status: string; created_at: string }[];
};

export function openSupportView(id: string, reason: string) {
  return request<SupportView>(`/admin/institutions/${encodeURIComponent(id)}/support-view`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }),
  });
}
