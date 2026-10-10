import { describe, expect, it } from "vitest";
import { getVerificationVerdict } from "../verification-verdict";

describe("Verification Verdict Matrix Unit Tests", () => {
  it("VERIFIED status yields VALID banner and valid tone", () => {
    const res = getVerificationVerdict("VERIFIED");
    expect(res.banner).toBe("VALID");
    expect(res.tone).toBe("valid");
    expect(res.headline).toContain("authentic");
  });

  it("TAMPERED, REVOKED, NOT_FOUND, ISSUER_SUSPENDED, KEY_REVOKED yield NOT VALID banner", () => {
    const invalidStatuses = ["TAMPERED", "REVOKED", "NOT_FOUND", "ISSUER_SUSPENDED", "KEY_REVOKED"];
    for (const status of invalidStatuses) {
      const res = getVerificationVerdict(status);
      expect(res.banner).toBe("NOT VALID");
      expect(res.tone).toBe("invalid");
    }
  });

  it("EXPIRED, DISPUTED, RATE_LIMITED, STORAGE_UNAVAILABLE yield CHECK STATUS banner", () => {
    const cautionStatuses = ["EXPIRED", "DISPUTED", "RATE_LIMITED", "STORAGE_UNAVAILABLE"];
    for (const status of cautionStatuses) {
      const res = getVerificationVerdict(status);
      expect(res.banner).toBe("CHECK STATUS");
      expect(res.tone).toBe("caution");
    }
  });

  it("ISSUER_ARCHIVED is amber and does not read as a valid endorsement", () => {
    const res = getVerificationVerdict("ISSUER_ARCHIVED");
    expect(res.banner).toBe("CHECK STATUS");
    expect(res.tone).toBe("caution");
    expect(res.headline).toBe(
      "Authentic as issued. The issuer is archived and no longer on the platform, so this credential can't be confirmed as current.",
    );
    expect(res.tone).not.toBe("valid");
  });

  it("unknown status falls back gracefully to CHECK STATUS", () => {
    const res = getVerificationVerdict("UNKNOWN_STATUS");
    expect(res.banner).toBe("CHECK STATUS");
    expect(res.tone).toBe("caution");
  });
});
