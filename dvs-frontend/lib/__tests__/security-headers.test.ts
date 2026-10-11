import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error the config is plain JavaScript (an .mjs file) without type declarations
import config from "../../next.config.mjs";

type HeaderRule = { source: string; headers: { key: string; value: string }[] };

describe("security headers", async () => {
  const rules: HeaderRule[] = await config.headers();
  const policy = rules.flatMap((rule) => rule.headers).find((header) => header.key === "Permissions-Policy")?.value ?? "";

  it("lets our own pages use the camera, which the QR scanner needs", () => {
    expect(policy).toContain("camera=(self)");
  });

  it("still keeps the camera away from embedded third-party content, and blocks the microphone and location", () => {
    expect(policy).not.toMatch(/camera=\*/);
    expect(policy).toContain("microphone=()");
    expect(policy).toContain("geolocation=()");
  });

  it("lets a certificate be previewed in a frame from a local blob: URL (otherwise the preview is blank)", () => {
    const source = readFileSync(join(__dirname, "../../middleware.ts"), "utf-8");
    expect(source).toMatch(/"frame-src [^"]*blob:/);
  });
});
