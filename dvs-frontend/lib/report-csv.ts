import { sanitizeCsvCell } from "@/lib/csv-download";
import type { ReportSummary } from "@/lib/services/reports";

const cell = (value: string | number) => `"${sanitizeCsvCell(String(value))}"`;

/**
 * The report as a spreadsheet: one row per figure, so it opens cleanly in Excel or Sheets.
 * Columns: Section, Item, Number. Text cells are protected against spreadsheet formulas.
 */
export function reportToCsv(report: ReportSummary): string {
  const rows: Array<[string, string, string | number]> = [
    ["Period", "From", report.period.from],
    ["Period", "To", report.period.to],
    ["Documents issued", "Total", report.issued.total],
  ];
  for (const [type, count] of Object.entries(report.issued.by_type)) rows.push(["Documents issued by type", type, count]);
  for (const [status, count] of Object.entries(report.issued.by_status)) rows.push(["Documents by status", status, count]);
  for (const { day, count } of report.issued.by_day) rows.push(["Documents issued per day", day, count]);

  rows.push(["Verifications", "Total", report.verifications.total]);
  for (const [outcome, count] of Object.entries(report.verifications.by_outcome)) {
    rows.push(["Verifications by result", outcome, count]);
  }
  for (const { day, count } of report.verifications.by_day) rows.push(["Verifications per day", day, count]);

  return ["Section,Item,Number", ...rows.map(([section, item, number]) => [cell(section), cell(item), typeof number === "number" ? number : cell(number)].join(","))].join("\r\n");
}

export function downloadReportCsv(report: ReportSummary): void {
  const blob = new Blob(["\ufeff" + reportToCsv(report)], { type: "text/csv;charset=utf-8" }); // BOM: Excel reads accents correctly
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ddvs-report-${report.period.from}-to-${report.period.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
