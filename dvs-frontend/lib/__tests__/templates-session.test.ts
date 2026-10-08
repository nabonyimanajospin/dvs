import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ok = (data: unknown) =>
  new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubDashboardWindow() {
  const dispatchEvent = vi.fn();
  const assign = vi.fn();
  vi.stubGlobal("window", {
    location: { origin: "http://localhost:3000", pathname: "/dashboard/templates", assign },
    dispatchEvent,
  });
  return { dispatchEvent, assign };
}

describe("templates session isolation", () => {
  it("loads templates with a valid staff session without clearing auth", async () => {
    const { dispatchEvent, assign } = stubDashboardWindow();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(ok([{ id: "t1", name: "Degree", created_at: "2026-01-01" }])),
    );

    const { apiFetchWithAuth } = await import("../api");
    const res = await apiFetchWithAuth<{ success: boolean; data: { id: string }[] }>("/templates");
    expect(res.data).toHaveLength(1);
    expect(dispatchEvent).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("treats plan-blocked templates as 403 without logging staff out", async () => {
    const { dispatchEvent, assign } = stubDashboardWindow();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            detail: "Template generation is only available on the Growth and Institutional plans.",
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const { apiFetchWithAuth, ApiError } = await import("../api");
    try {
      await apiFetchWithAuth("/templates");
      throw new Error("expected ApiError");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as InstanceType<typeof ApiError>).status).toBe(403);
    }
    expect(assign).not.toHaveBeenCalled();
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it("does not clear staff session when student-portal/me 401s on a dashboard page", async () => {
    const { dispatchEvent, assign } = stubDashboardWindow();
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetch);

    const { apiFetchWithAuth } = await import("../api");
    await expect(apiFetchWithAuth("/student-portal/me")).rejects.toThrow(/verification code/i);
    expect(assign).not.toHaveBeenCalled();
    expect(dispatchEvent).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0][0])).toContain("/student-portal/me");
  });

  it("does not log staff out when templates 401s but /auth/me is still alive", async () => {
    const { assign } = stubDashboardWindow();
    const fetch = vi
      .fn()
      // initial templates call
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      // refresh fails
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      // staffSessionAlive probe
      .mockResolvedValueOnce(ok({ id: "admin-1", role: "institution_admin" }))
      // recovery retry — plan blocked
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Template generation is only available on the Growth and Institutional plans." }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetch);

    const { apiFetchWithAuth, ApiError } = await import("../api");
    try {
      await apiFetchWithAuth("/templates");
      throw new Error("expected ApiError");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as InstanceType<typeof ApiError>).status).toBe(403);
    }
    expect(assign).not.toHaveBeenCalled();
    expect(fetch.mock.calls.map((call) => String(call[0]).split("/api/v1")[1])).toEqual([
      "/templates",
      "/auth/refresh",
      "/auth/me",
      "/templates",
    ]);
  });

  it("still redirects staff to login when session is truly expired", async () => {
    const { assign } = stubDashboardWindow();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetch);

    const { apiFetchWithAuth, ApiError } = await import("../api");
    await expect(apiFetchWithAuth("/templates")).rejects.toBeInstanceOf(ApiError);
    expect(assign).toHaveBeenCalledWith(
      expect.stringContaining("/login?next=%2Fdashboard%2Ftemplates&reason=session_expired"),
    );
    expect(fetch.mock.calls.map((call) => String(call[0]).split("/api/v1")[1])).toEqual([
      "/templates",
      "/auth/refresh",
      "/auth/me",
    ]);
  });
});
