import { apiFetchWithAuth } from "@/lib/api";

export type DayCount = { day: string; count: number };

export type ReportSummary = {
  period: { from: string; to: string };
  issued: {
    total: number;
    by_type: Record<string, number>;
    by_status: Record<string, number>;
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
