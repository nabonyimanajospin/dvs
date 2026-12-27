import { describe, expect, it } from "vitest";
import { tooLarge } from "../upload-limits";

const MB = 1024 * 1024;

describe("tooLarge", () => {
  it("lets through what the server accepts and stops the rest before it is sent", () => {
    expect(tooLarge([{ size: 20 * MB }, { size: 29 * MB }])).toBeNull();
    expect(tooLarge([{ size: 30 * MB }, { size: 30 * MB }])).toMatch(/60 MB together.*at most 50 MB/);
    expect(tooLarge([{ size: 50 * MB }])).toMatch(/Split them/);
  });
});
