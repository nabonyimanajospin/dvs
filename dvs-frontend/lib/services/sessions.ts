import { apiFetchWithAuth } from "@/lib/api";

export type SessionEntry = {
  id: string;
  device: string;
  ip_address: string | null;
  signed_in_at: string;
  last_active_at: string;
  /** The device you are using right now. */
  current: boolean;
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

export async function listMySessions(): Promise<SessionEntry[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ sessions: SessionEntry[] }>>("/auth/sessions");
  if (!res.success) throw new Error(res.error?.message || "Could not load your sessions");
  return res.data.sessions;
}

export async function signOutSession(id: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/auth/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.success) throw new Error(res.error?.message || "Could not sign that device out");
}

export async function signOutOtherSessions(): Promise<number> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ signed_out: number }>>("/auth/sessions/revoke-others", { method: "POST" });
  if (!res.success) throw new Error(res.error?.message || "Could not sign the other devices out");
  return res.data.signed_out;
}
