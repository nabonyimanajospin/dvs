import { describe, expect, it } from "vitest";
import { describeValidity, validityProblem, validityToIso } from "../bulk-validity";

const NOW = new Date(2026, 9, 17, 10, 0, 0); // 17 October 2026, local time

describe("batch validity", () => {
  it("never expires by default and sends nothing", () => {
    expect(validityToIso({ mode: "never" }, NOW)).toBeNull();
    expect(validityProblem({ mode: "never" }, NOW)).toBeNull();
    expect(describeValidity({ mode: "never" }, NOW)).toBe("never expires");
  });

  it("a date means the end of that day, local time", () => {
    const end = new Date(validityToIso({ mode: "date", date: "2027-06-30" }, NOW)!);
    expect([end.getFullYear(), end.getMonth(), end.getDate(), end.getHours(), end.getMinutes()]).toEqual([2027, 5, 30, 23, 59]);
  });

  it("any number of years or months can be typed, counted from today", () => {
    const years = new Date(validityToIso({ mode: "after", amount: 4, unit: "years" }, NOW)!);
    expect([years.getFullYear(), years.getMonth(), years.getDate()]).toEqual([2030, 9, 17]);
    const months = new Date(validityToIso({ mode: "after", amount: 18, unit: "months" }, NOW)!);
    expect([months.getFullYear(), months.getMonth(), months.getDate()]).toEqual([2028, 3, 17]);
    expect(describeValidity({ mode: "after", amount: 1, unit: "years" }, NOW)).toMatch(/^is valid for 1 year, until /);
    expect(describeValidity({ mode: "after", amount: 18, unit: "months" }, NOW)).toMatch(/^is valid for 18 months, until /);
  });

  it("does not spill into the next month at the end of a month", () => {
    const end = new Date(validityToIso({ mode: "after", amount: 1, unit: "months" }, new Date(2027, 0, 31, 9, 0, 0))!);
    expect([end.getFullYear(), end.getMonth(), end.getDate()]).toEqual([2027, 1, 28]);
  });

  it("refuses a past day, a missing day, zero, decimals and more than fifty years", () => {
    expect(validityProblem({ mode: "date", date: "2026-10-16" }, NOW)).toMatch(/passed/);
    expect(validityProblem({ mode: "date", date: "" }, NOW)).toMatch(/Choose the last day/);
    expect(validityProblem({ mode: "date", date: "2100-01-01" }, NOW)).toMatch(/50 years/);
    expect(validityProblem({ mode: "after", amount: 0, unit: "years" }, NOW)).toMatch(/whole number/);
    expect(validityProblem({ mode: "after", amount: 1.5, unit: "years" }, NOW)).toMatch(/whole number/);
    expect(validityProblem({ mode: "after", amount: 51, unit: "years" }, NOW)).toMatch(/50 years at most/);
    expect(validityProblem({ mode: "after", amount: 601, unit: "months" }, NOW)).toMatch(/50 years at most/);
    expect(validityProblem({ mode: "after", amount: 600, unit: "months" }, NOW)).toBeNull();
    expect(validityToIso({ mode: "date", date: "2026-10-16" }, NOW)).toBeNull();
  });

  it("today is still fine until the end of the day", () => {
    expect(validityProblem({ mode: "date", date: "2026-10-17" }, NOW)).toBeNull();
  });
});
