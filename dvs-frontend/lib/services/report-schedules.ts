import { apiFetchWithAuth } from "@/lib/api";

export type ReportSchedule = {
  id: string;
  frequency: "weekly" | "monthly";
  recipients: string[];
  active: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  last_result: string | null;
};

export type ScheduleList = { schedules: ReportSchedule[]; limits: { schedules: number; recipients: number } };

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetchWithAuth<ApiEnvelope<T>>(`/report-schedules${path}`, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (!res.success) throw new Error(res.error?.message || "That did not work. Please try again.");
  return res.data;
}

/** Split what a person typed or pasted ("a@x.org, b@y.org" or one per line) into addresses. */
export function parseRecipients(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export const listSchedules = () => call<ScheduleList>("");
export const createSchedule = (frequency: string, recipients: string[]) =>
  call<ReportSchedule>("", { method: "POST", body: JSON.stringify({ frequency, recipients }) });
export const updateSchedule = (id: string, change: Partial<Pick<ReportSchedule, "frequency" | "recipients" | "active">>) =>
  call<ReportSchedule>(`/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(change) });
export const deleteSchedule = (id: string) => call<{ status: string }>(`/${encodeURIComponent(id)}`, { method: "DELETE" });
export const sendScheduleNow = (id: string) => call<{ queued: number }>(`/${encodeURIComponent(id)}/send-now`, { method: "POST" });
