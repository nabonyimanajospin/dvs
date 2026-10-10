import { describe, expect, it } from "vitest";
import { reportToCsv } from "../report-csv";
import type { ReportSummary } from "../services/reports";

const report: ReportSummary = {
  period: { from: "2026-10-01", to: "2026-10-10" },
  issued: {
    total: 3,
    by_type: { DEG: 2, CRT: 1 },
    by_status: { active: 3 },
    by_day: [{ day: "2026-10-02", count: 3 }],
  },
  verifications: {
    total: 2,
    by_outcome: { VERIFIED: 1, TAMPERED: 1 },
    by_day: [{ day: "2026-10-03", count: 2 }],
    warnings: { TAMPERED: 1, REVOKED: 0, KEY_REVOKED: 0, ISSUER_SUSPENDED: 0 },
  },
};

describe("reportToCsv", () => {
  const lines = reportToCsv(report).split("\r\n");

  it("starts with a header and has one row per figure", () => {
    expect(lines[0]).toBe("Section,Item,Number");
    expect(lines).toContain('"Documents issued","Total",3');
    expect(lines).toContain('"Documents issued by type","DEG",2');
    expect(lines).toContain('"Verifications by result","TAMPERED",1');
    expect(lines).toContain('"Documents issued per day","2026-10-02",3');
  });

  it("states the period it covers", () => {
    expect(lines).toContain('"Period","From","2026-10-01"');
    expect(lines).toContain('"Period","To","2026-10-10"');
  });

  it("does not let a label run as a spreadsheet formula", () => {
    const risky = { ...report, issued: { ...report.issued, by_type: { "=HYPERLINK(1)": 1 } } };
    expect(reportToCsv(risky)).toContain(`"'=HYPERLINK(1)"`);
  });
});
