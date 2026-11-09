import { apiFetchWithAuth, resolveApiBase } from "@/lib/api";

export type DayCount = { day: string; count: number };

export type ReportSummary = {
  period: { from: string; to: string };
  issued: {
    total: number;
    by_type: Record<string, number>;
    by_department?: Record<string, number>;
    by_status: Record<string, number>;
    /** Submissions in the period that are still waiting for approval; they are not counted in `total`. */
    waiting_approval?: number;
    by_day: DayCount[];
  };
  verifications: {
    total: number;
    by_outcome: Record<string, number>;
    by_day: DayCount[];
    warnings: Record<string, number>;
  };
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

export async function getReportSummary(dateFrom?: string, dateTo?: string): Promise<ReportSummary> {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  const query = params.toString();
  const res = await apiFetchWithAuth<ApiEnvelope<ReportSummary>>(`/documents/reports/summary${query ? `?${query}` : ""}`);
  if (!res.success) throw new Error(res.error?.message || "Could not load the report");
  return res.data;
}

export type InstitutionActivityRow = {
  name: string;
  code: string;
  status: string;
  issued: number;
  checks: number;
  warnings: number;
};

/** The platform administrator's report: the same figures across every institution, plus each institution's share. */
export type PlatformReportSummary = ReportSummary & {
  /** Present when the report covers one institution only. */
  institution?: { name: string; code: string; status: string };
  /** Present for the report across every institution. */
  institutions?: {
    total: number;
    new_applications: number;
    by_status: Record<string, number>;
    activity: InstitutionActivityRow[];
  };
};

/** The platform report, or with `institutionCode` the same report for that one institution. */
export async function getPlatformReportSummary(dateFrom?: string, dateTo?: string, institutionCode?: string): Promise<PlatformReportSummary> {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  if (institutionCode) params.set("institution", institutionCode);
  const query = params.toString();
  const res = await apiFetchWithAuth<ApiEnvelope<PlatformReportSummary>>(`/admin/reports/summary${query ? `?${query}` : ""}`);
  if (!res.success) throw new Error(res.error?.message || "Could not load the platform report");
  return res.data;
}

export type CheckRow = { document_id: string; outcome: string; ip: string | null; checked_at: string };
export type CheckPage = { total: number; limit: number; offset: number; items: CheckRow[] };

/** The verification report: every check of this institution's documents in the period, newest first. */
export async function listChecksInPeriod(dateFrom: string, dateTo: string, offset = 0, limit = 25): Promise<CheckPage> {
  const params = new URLSearchParams({ date_from: dateFrom, date_to: dateTo, limit: String(limit), offset: String(offset) });
  const res = await apiFetchWithAuth<ApiEnvelope<CheckPage>>(`/documents/verifications?${params.toString()}`);
  if (!res.success) throw new Error(res.error?.message || "Could not load the verification report");
  return res.data;
}

/** Save a file the server builds (the whole period, not only the rows on screen). */
export async function downloadServerFile(path: string, filename: string): Promise<void> {
  const res = await fetch(`${resolveApiBase()}${path}`, { credentials: "include", cache: "no-store" });
  if (!res.ok) {
    const problem = await res.json().catch(() => ({}));
    throw new Error(problem?.error?.message || problem?.detail || "The download failed.");
  }
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
