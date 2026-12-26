import { describe, expect, it } from "vitest";
import { METHOD_LABELS, OUTCOME_LABELS, methodLabel } from "../outcomes";
import { verifyHref } from "../services/verification";
import { getVerificationVerdict } from "../verification-verdict";

describe("how a check was started", () => {
  it("builds the page address with the way in, and keeps odd IDs intact", () => {
    expect(verifyHref("DTC-DIP-2026-000001", "id")).toBe("/verify/DTC-DIP-2026-000001?via=id");
    expect(verifyHref("A/B 1", "qr")).toBe("/verify/A%2FB%201?via=qr");
  });

  it("names every method the server records, and says so plainly when none was recorded", () => {
    for (const method of ["id", "qr", "link", "file", "api"]) expect(METHOD_LABELS[method]).toBeTruthy();
    expect(methodLabel(null)).toBe("Not recorded");
    expect(methodLabel(undefined)).toBe("Not recorded");
    expect(methodLabel("future")).toBe("future");
  });
});

describe("a replaced document", () => {
  it("has a name in lists and is never shown as valid", () => {
    expect(OUTCOME_LABELS.REPLACED).toBe("Replaced");
    const verdict = getVerificationVerdict("REPLACED");
    expect(verdict.banner).toBe("NOT VALID");
    expect(verdict.headline).toContain("corrected version");
  });
});
