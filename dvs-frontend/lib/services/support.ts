import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";

export type SupportReply = {
  id: string;
  author_role: string;
  author_email?: string | null;
  body: string;
  created_at: string | null;
  read_at: string | null;
};

export type SupportMessage = {
  id: string;
  institution_id: string;
  institution_name: string;
  institution_code?: string;
  sender_email: string;
  sender_role?: string | null;
  subject: string;
  body: string;
  status: string;
  admin_read_at: string | null;
  created_at: string;
  replies?: SupportReply[];
  unread_reply_count?: number;
};

export async function sendSupportMessage(payload: {
  subject: string;
  body: string;
}): Promise<SupportMessage> {
  const res = await apiFetchWithAuth<ApiEnvelope<SupportMessage>>("/institutions/support/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to send message");
  return res.data;
}

export async function listMySupportMessages(): Promise<SupportMessage[]> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ messages: SupportMessage[] }>>(
    "/institutions/support/messages",
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to load messages");
  return res.data.messages;
}

export async function markMySupportRepliesRead(messageId: string): Promise<SupportMessage> {
  const res = await apiFetchWithAuth<ApiEnvelope<SupportMessage>>(
    `/institutions/support/messages/${messageId}/replies/read`,
    { method: "PATCH" },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to update message");
  return res.data;
}

export async function getAdminSupportMessages(unreadOnly = false): Promise<{
  unread_count: number;
  messages: SupportMessage[];
}> {
  const q = unreadOnly ? "?unread_only=true" : "";
  const res = await apiFetchWithAuth<ApiEnvelope<{ unread_count: number; messages: SupportMessage[] }>>(
    `/admin/support/messages${q}`,
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to load support messages");
  return res.data;
}

export async function markSupportMessageRead(messageId: string): Promise<SupportMessage> {
  const res = await apiFetchWithAuth<ApiEnvelope<SupportMessage>>(
    `/admin/support/messages/${messageId}/read`,
    { method: "PATCH" },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to update message");
  return res.data;
}

export async function replyToSupportMessage(messageId: string, body: string): Promise<SupportMessage> {
  const res = await apiFetchWithAuth<ApiEnvelope<SupportMessage>>(
    `/admin/support/messages/${messageId}/reply`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
    },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to send reply");
  return res.data;
}

export async function deleteSupportMessage(messageId: string): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/support/messages/${encodeURIComponent(messageId)}`, { method: "DELETE" });
  if (!res.success) throw new Error(res.error?.message || "Could not delete the message");
}
