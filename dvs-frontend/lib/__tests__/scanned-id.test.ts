import { describe, expect, it } from "vitest";
import { documentIdFromScan } from "../scanned-id";

describe("documentIdFromScan", () => {
  it("takes the ID from a DDVS verify link, wherever it is hosted", () => {
    expect(documentIdFromScan("https://ddvs.example.rw/verify/DTC-DIP-2026-000001")).toBe("DTC-DIP-2026-000001");
    expect(documentIdFromScan("http://localhost:3000/verify/RTB-CRT-2026-ABC123?utm=1#top")).toBe("RTB-CRT-2026-ABC123");
    expect(documentIdFromScan("https://x.rw/en/verify/RTB-CRT-2026-ABC123/")).toBe("RTB-CRT-2026-ABC123");
  });

  it("understands percent-encoded and slash-containing IDs", () => {
    expect(documentIdFromScan("https://x.rw/verify/RTB%2FDEG%2F2026%2F7")).toBe("RTB/DEG/2026/7");
    expect(documentIdFromScan("https://x.rw/verify/RTB/DEG/2026/7")).toBe("RTB/DEG/2026/7");
  });

  it("accepts a bare ID", () => {
    expect(documentIdFromScan("  DTC-DIP-2026-000001 \n")).toBe("DTC-DIP-2026-000001");
  });

  it("refuses links that are not a verify link, so a scan can never send people elsewhere", () => {
    expect(documentIdFromScan("https://evil.example/login")).toBeNull();
    expect(documentIdFromScan("https://evil.example/verify")).toBeNull();
    expect(documentIdFromScan("https://evil.example/verify/")).toBeNull();
  });

  it("refuses anything that is not shaped like an ID", () => {
    for (const bad of [
      "javascript:alert(1)",
      "<script>alert(1)</script>",
      "RTB DIP 2026",
      "../../etc/passwd",
      "https://x.rw/verify/../admin",
      "https://x.rw/verify/%E0%A4%A",
      "ab",
      "",
      "A".repeat(200),
      "WIFI:S:home;T:WPA;P:secret;;",
    ]) {
      expect(documentIdFromScan(bad), bad).toBeNull();
    }
  });

  it("refuses an oversized scan without trying to read it", () => {
    expect(documentIdFromScan("https://x.rw/verify/" + "A".repeat(500))).toBeNull();
  });
});
