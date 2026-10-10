import { describe, expect, it } from "vitest";
import { describeAuditChain } from "../audit-chain-ui";

describe("describeAuditChain", () => {
  it("green copy names the current key and never says secure", () => {
    const view = describeAuditChain({
      integrity_ok: true,
      protected_ok: true,
      ok: true,
      entries_checked: 20,
      era_coverage: { current_protected: 20 },
    });
    expect(view.tone).toBe("protected");
    expect(view.detail).toBe("All 20 entries verified with the current key.");
    expect(view.detail.toLowerCase()).not.toContain("secure");
    expect(view.tailNote.toLowerCase()).toContain("newest");
  });

  it("amber when integrity holds and some rows are legacy", () => {
    const view = describeAuditChain({
      integrity_ok: true,
      protected_ok: false,
      ok: false,
      entries_checked: 293,
      era_coverage: {
        pipe_integrity_only: 93,
        legacy_hmac_integrity_only: 16,
        current_protected: 184,
      },
    });
    expect(view.tone).toBe("legacy");
    expect(view.detail).toContain("109 of 293");
    expect(view.detail).toContain("93 pipe");
    expect(view.detail.toLowerCase()).not.toContain("tamper");
  });

  it("healthy payload with no status field is protected, not a tamper alarm", () => {
    const payload = {
      integrity_ok: true,
      protected_ok: true,
      ok: true,
      entries_checked: 20,
      era_coverage: { current_protected: 20 },
      first_violation_id: null,
      violation_kind: null,
      message: "Audit chain fully protected. 20 entries — all current HMAC.",
    };
    expect(payload).not.toHaveProperty("status");
    const view = describeAuditChain(payload);
    expect(view.tone).toBe("protected");
    expect(view.detail).toBe("All 20 entries verified with the current key.");
    expect(`${view.title} ${view.detail} ${view.badge}`.toLowerCase()).not.toContain("tamper");
    expect(view.title.toLowerCase()).not.toContain("failure");
  });

  it("red shows violation kind and row id", () => {
    const view = describeAuditChain({
      integrity_ok: false,
      protected_ok: false,
      ok: false,
      entries_checked: 10,
      first_violation_id: 10,
      violation_kind: "era_downgrade",
    });
    expect(view.tone).toBe("broken");
    expect(view.detail).toBe("era_downgrade at audit log id 10.");
    expect(view.badge).toBe("era downgrade");
  });
});
