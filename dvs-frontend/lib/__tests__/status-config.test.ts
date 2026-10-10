import { describe, expect, it } from "vitest";
import { STATUS_CONFIG } from "../../components/verify/VerificationResultCard";

describe("Verification Status Configuration Tests", () => {
  const REQUIRED_STATUSES = [
    "VERIFIED",
    "NOT_FOUND",
    "TAMPERED",
    "REVOKED",
    "EXPIRED",
    "DISPUTED",
    "ISSUER_SUSPENDED",
    "ISSUER_ARCHIVED",
    "KEY_REVOKED",
    "RATE_LIMITED",
    "STORAGE_UNAVAILABLE",
  ] as const;

  it("contains all expected verification status keys", () => {
    REQUIRED_STATUSES.forEach((statusKey) => {
      expect(STATUS_CONFIG[statusKey]).toBeDefined();
    });
  });

  it("ensures every status configuration has label, title, description, and icon", () => {
    Object.entries(STATUS_CONFIG).forEach(([key, config]) => {
      expect(config.label, `Status ${key} missing label`).toBeTruthy();
      expect(config.title, `Status ${key} missing title`).toBeTruthy();
      expect(config.description, `Status ${key} missing description`).toBeTruthy();
      expect(config.icon, `Status ${key} missing icon`).toBeDefined();
    });
  });

  it("verifies tone assignments for VERIFIED and TAMPERED states", () => {
    expect(STATUS_CONFIG.VERIFIED.tone).toBe("success");
    expect(STATUS_CONFIG.TAMPERED.tone).toBe("danger");
    expect(STATUS_CONFIG.ISSUER_ARCHIVED.tone).toBe("warning");
    expect(STATUS_CONFIG.KEY_REVOKED.tone).toBe("danger");
    expect(STATUS_CONFIG.ISSUER_ARCHIVED.description).toBe(
      "Authentic as issued. The issuer is archived and no longer on the platform, so this credential can't be confirmed as current.",
    );
  });
});
