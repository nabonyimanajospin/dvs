import { describe, expect, it } from "vitest";

import { chatDate, initials } from "../chat-date";

const NOW = new Date(2026, 10, 9, 15, 30); // Mon 9 Nov 2026, 15:30 local

describe("chatDate", () => {
  it("shows the time for today", () => {
    expect(chatDate(new Date(2026, 10, 9, 8, 5), NOW)).toMatch(/08[:.]05|8[:.]05/);
  });

  it("says Yesterday for the day before, even just after midnight", () => {
    expect(chatDate(new Date(2026, 10, 8, 23, 59), NOW)).toBe("Yesterday");
  });

  it("shows the weekday within the last week, and a short date before that", () => {
    const weekday = new Date(2026, 10, 5, 12).toLocaleDateString([], { weekday: "short" });
    expect(chatDate(new Date(2026, 10, 5, 12), NOW)).toBe(weekday);
    expect(chatDate(new Date(2026, 9, 1, 12), NOW)).toMatch(/01.*10.*26|10.*01.*26/);
  });

  it("gives an empty string for missing or broken dates", () => {
    expect(chatDate(null, NOW)).toBe("");
    expect(chatDate("not a date", NOW)).toBe("");
  });
});

describe("initials", () => {
  it("takes the first and last name", () => {
    expect(initials("Aline Uwase Mukamana")).toBe("AM");
    expect(initials("  jean  ")).toBe("J");
    expect(initials("")).toBe("?");
  });
});
