import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { config, proxy } from "../../proxy";

const JWT = "aaa.bbb.ccc";

function visit(path: string, cookies: Record<string, string> = {}) {
  const cookie = Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join("; ");
  return proxy(new NextRequest(`https://ddvs.test${path}`, { headers: cookie ? { cookie } : {} }));
}

function redirectOf(response: Response) {
  const location = response.headers.get("location");
  return location ? new URL(location) : null;
}

describe("sign-in guard", () => {
  it.each([
    ["/dashboard", "/login"],
    ["/dashboard/documents", "/login"],
    ["/admin", "/dvs-admin"],
    ["/admin/institutions/1", "/dvs-admin"],
    ["/student/dashboard", "/student/login"],
  ])("sends a signed-out visitor from %s to %s and remembers the page", (path, login) => {
    const target = redirectOf(visit(path));
    expect(target?.pathname).toBe(login);
    expect(target?.searchParams.get("next")).toBe(path);
  });

  it("does not accept a cookie that is not a token, or the wrong kind of session", () => {
    expect(redirectOf(visit("/dashboard", { access_token: "nonsense" }))?.pathname).toBe("/login");
    expect(redirectOf(visit("/student/dashboard", { access_token: JWT }))?.pathname).toBe("/student/login");
    expect(redirectOf(visit("/admin", { student_access_token: JWT }))?.pathname).toBe("/dvs-admin");
  });

  it("lets signed-in people through, including on a refresh token alone", () => {
    expect(redirectOf(visit("/dashboard", { access_token: JWT }))).toBeNull();
    expect(redirectOf(visit("/dashboard", { refresh_token: JWT }))).toBeNull();
    expect(redirectOf(visit("/student/dashboard", { student_access_token: JWT }))).toBeNull();
  });

  it.each(["/", "/verify", "/verify/RTB-DIP-2026-000001", "/institutions", "/trust", "/register"])("never asks for sign-in on %s", (path) => {
    expect(redirectOf(visit(path))).toBeNull();
  });
});

describe("security headers", () => {
  it("uses a new script nonce for every request and allows no inline script", () => {
    const [first, second] = [visit("/"), visit("/")];
    const nonce = first.headers.get("x-nonce");
    expect(nonce).toBeTruthy();
    expect(second.headers.get("x-nonce")).not.toBe(nonce);
    const scripts = first.headers.get("content-security-policy")?.split("; ").find((part) => part.startsWith("script-src"));
    expect(scripts).toContain(`'nonce-${nonce}'`);
    expect(scripts).not.toContain("unsafe-inline");
  });

  it("protects redirects too, and forbids framing", () => {
    expect(visit("/dashboard").headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });

  it("runs on every page but not on the API or static files", () => {
    const pattern = new RegExp(`^${config.matcher[0]}$`);
    expect(["/", "/dashboard", "/admin", "/verify/x"].every((path) => pattern.test(path))).toBe(true);
    expect(["/api/v1/x", "/_next/static/a.js", "/favicon.ico"].some((path) => pattern.test(path))).toBe(false);
  });
});
