import { apiFetch, apiFetchWithAuth } from "@/lib/api";

export type WatchdogProblem = { code: string; severity: "critical" | "warning"; title: string; action: string; first_seen: string };

export type SystemOverview = {
  health: { status: "ok" | "degraded"; checks: Record<string, string> };
  watchdog: { last_run_at: string | null; problems: WatchdogProblem[] };
  maintenance: { enabled: boolean; message: string; since?: string | null };
  backup: {
    state: "ok" | "stale" | "never";
    last_success_at: string | null;
    age_hours: number | null;
    stamp: string | null;
    max_age_hours: number;
    reporting_enabled: boolean;
  };
  /** Outbox counts. "not_sent" means no mail server was set up, so the email never went anywhere. */
  emails?: { pending: number; failed: number; not_sent: number };
  integrations: { name: string; connected: boolean; detail: string }[];
  security_policy: { name: string; value: string; good: boolean }[];
  app: { name: string; environment: string };
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

async function authed<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetchWithAuth<ApiEnvelope<T>>(`/admin/system${path}`, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (!res.success) throw new Error(res.error?.message || "That did not work. Please try again.");
  return res.data;
}

export const getSystemOverview = () => authed<SystemOverview>("");
export const setMaintenance = (enabled: boolean, message: string) =>
  authed<SystemOverview["maintenance"]>("/maintenance", { method: "POST", body: JSON.stringify({ enabled, message }) });
export const runChecksNow = () => authed<{ summary: Record<string, number>; watchdog: SystemOverview["watchdog"] }>("/checks/run", { method: "POST" });

/** For the website banner: anyone may ask. Never throws, because a banner must not break a page. */
export async function getPublicMaintenance(signal?: AbortSignal): Promise<{ enabled: boolean; message: string }> {
  try {
    const res = await apiFetch<ApiEnvelope<{ maintenance: { enabled: boolean; message: string } }>>("/system/status", { signal });
    return res.success ? res.data.maintenance : { enabled: false, message: "" };
  } catch {
    return { enabled: false, message: "" };
  }
}

export type ApiKeyRow = {
  id: string;
  name: string;
  prefix: string;
  uses: number;
  active: boolean;
  created_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
};

export const listApiKeys = () => authed<{ keys: ApiKeyRow[]; per_key_requests_per_minute: number }>("/api-keys");
/** The returned `key` is shown to the person once and exists nowhere else. */
export const createApiKey = (name: string) =>
  authed<ApiKeyRow & { key: string }>("/api-keys", { method: "POST", body: JSON.stringify({ name }) });
export const revokeApiKey = (id: string) => authed<ApiKeyRow>(`/api-keys/${encodeURIComponent(id)}`, { method: "DELETE" });

export type TestEmailResult = { sent: boolean; configured: boolean; message: string };
export const sendTestEmail = () => authed<TestEmailResult>("/test-email", { method: "POST" });
