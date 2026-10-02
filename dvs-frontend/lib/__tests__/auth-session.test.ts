import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const user = { id: "user-1", email: "admin@example.test", role: "super_admin" as const, institution_id: null, terms_agreed: true, must_change_password: false };
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { "Content-Type": "application/json" } });

beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("session recovery", () => {
  it("refreshes expired access credentials before treating a session as anonymous", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(ok({})).mockResolvedValueOnce(ok(user));
    vi.stubGlobal("fetch", fetch);
    const { resolveCurrentUser } = await import("../services/auth");
    expect(await resolveCurrentUser()).toEqual(user);
    expect(fetch.mock.calls.map(call => String(call[0]).split("/api/v1")[1])).toEqual(["/auth/me", "/auth/refresh", "/auth/me"]);
  });

  it("does not cache a connection failure as a logout", async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(ok(user));
    vi.stubGlobal("fetch", fetch);
    const { resolveCurrentUser } = await import("../services/auth");
    await expect(resolveCurrentUser()).rejects.toThrow();
    expect(await resolveCurrentUser()).toEqual(user);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("preserves cached identity when refresh is temporarily unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(new Response(null, { status: 503 })));
    const { resolveCurrentUser, seedAuthCache, getCachedUser } = await import("../services/auth");
    seedAuthCache(user);
    await expect(resolveCurrentUser({ force: true })).rejects.toThrow();
    expect(getCachedUser()).toEqual(user);
  });

  it("clears stale identity and notifies auth listeners after confirmed session expiry", async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", {
      location: { origin: "http://localhost:3000", pathname: "/dashboard" },
      dispatchEvent,
    });
    vi.useFakeTimers();
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetch);

    const { resolveCurrentUser, seedAuthCache, getCachedUser } = await import("../services/auth");
    seedAuthCache(user);
    vi.setSystemTime(Date.now() + 11 * 60 * 1000);

    expect(await resolveCurrentUser()).toEqual(user);
    await vi.runAllTimersAsync();
    for (let i = 0; i < 5; i += 1) await Promise.resolve();

    expect(getCachedUser()).toBeNull();
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
  });

  it("does not let an old session response overwrite a new login", async () => {
    let respond!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => new Promise<Response>(resolve => { respond = resolve; })));
    const { resolveCurrentUser, seedAuthCache, getCachedUser } = await import("../services/auth");
    const pending = resolveCurrentUser();
    seedAuthCache(user);
    respond(ok({ ...user, id: "old-user" }));
    expect(await pending).toEqual(user);
    expect(getCachedUser()).toEqual(user);
  });

  it("keeps MFA challenges separate from authenticated profiles", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(ok({ mfa_required: true, mfa_challenge_token: "challenge" })).mockResolvedValueOnce(ok({ user }));
    vi.stubGlobal("fetch", fetch);
    const { loginUser, verifyMfaLogin, getCachedUser } = await import("../services/auth");
    expect((await loginUser(user.email, "password")).mfa_required).toBe(true);
    expect(getCachedUser()).toBeNull();
    expect(await verifyMfaLogin("challenge", "123456")).toEqual(user);
    expect(getCachedUser()).toEqual(user);
  });
});
