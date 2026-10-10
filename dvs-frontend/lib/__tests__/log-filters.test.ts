import { describe, expect, it } from "vitest";
import { dateRangeProblem, EMPTY_LOG_FILTERS, hasActiveFilters, logFilterParams } from "../log-filters";

describe("log filters", () => {
  it("sends nothing when no filter is set", () => {
    expect(logFilterParams(EMPTY_LOG_FILTERS).toString()).toBe("");
    expect(hasActiveFilters(EMPTY_LOG_FILTERS)).toBe(false);
  });

  it("sends only the filters that are set, using the API's names", () => {
    const params = logFilterParams({ search: "  RTB-DIP  ", outcome: "REVOKED", dateFrom: "2026-10-01", dateTo: "" });
    expect(params.get("search")).toBe("RTB-DIP");
    expect(params.get("outcome")).toBe("REVOKED");
    expect(params.get("date_from")).toBe("2026-10-01");
    expect(params.has("date_to")).toBe(false);
  });

  it("treats a search of only spaces as no filter", () => {
    expect(hasActiveFilters({ ...EMPTY_LOG_FILTERS, search: "   " })).toBe(false);
  });

  it("warns when the end date is before the start date", () => {
    expect(dateRangeProblem({ ...EMPTY_LOG_FILTERS, dateFrom: "2026-10-10", dateTo: "2026-10-01" })).toMatch(/before/);
    expect(dateRangeProblem({ ...EMPTY_LOG_FILTERS, dateFrom: "2026-10-01", dateTo: "2026-10-01" })).toBeNull();
    expect(dateRangeProblem({ ...EMPTY_LOG_FILTERS, dateFrom: "2026-10-01" })).toBeNull();
  });
});
