import { expect, test } from "@playwright/test";

test("institution sidebar collapses to an accessible rail and can stay pinned open", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop sidebar is replaced by the mobile dashboard navigation.");

  await page.context().addCookies([
    { name: "access_token", value: "test.access.token", url: "http://localhost:3000" },
  ]);

  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: "test-institution-admin",
            email: "admin@example.test",
            role: "institution_admin",
            institution_id: "test-institution",
            terms_agreed: true,
            must_change_password: false,
          },
        },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard");

  const sidebar = page.locator("aside").filter({ has: page.getByRole("navigation", { name: "Dashboard sections" }) });
  const nav = page.getByRole("navigation", { name: "Dashboard sections" });
  const documentsLink = nav.getByRole("link", { name: "All Credentials" });
  const toggle = sidebar.getByRole("button", { name: "Pin expanded navigation" });

  await expect(documentsLink).toHaveAttribute("title", "All Credentials");
  await expect(sidebar).toHaveCSS("width", "72px");

  await sidebar.hover();
  await expect(sidebar).toHaveCSS("width", "240px");
  await expect(documentsLink).toBeVisible();
  await page.mouse.move(500, 100);
  await expect(sidebar).toHaveCSS("width", "72px");

  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(sidebar.getByRole("button", { name: "Unpin expanded navigation" })).toHaveAttribute("aria-expanded", "true");
  await page.locator("body").click({ position: { x: 500, y: 100 } });
  await expect(sidebar).toHaveCSS("width", "240px");
});

test("a mounted institution dashboard returns to sign-in after session expiry", async ({ page, isMobile }) => {
  test.skip(isMobile, "This verifies the desktop institution dashboard provider.");

  await page.context().addCookies([
    { name: "access_token", value: "test.access.token", url: "http://localhost:3000" },
  ]);
  let expired = false;
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) {
      if (expired) return route.fulfill({ status: 401, json: { detail: "Session expired" } });
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: "test-institution-admin",
            email: "admin@example.test",
            role: "institution_admin",
            institution_id: "test-institution",
            terms_agreed: true,
            must_change_password: false,
          },
        },
      });
    }
    if (path.endsWith("/auth/refresh") && expired) {
      return route.fulfill({ status: 401, json: { detail: "Refresh session expired" } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Your workspace" })).toBeVisible();

  expired = true;
  await page.evaluate(() => window.dispatchEvent(new Event("dvs-auth-state-changed")));

  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard$/);
  await expect(page.getByRole("heading", { name: "Institution Login" })).toBeVisible();
});

test("auditors cannot reach template management from a direct URL", async ({ page, isMobile }) => {
  test.skip(isMobile, "This verifies the desktop dashboard role guard.");

  await page.context().addCookies([
    { name: "access_token", value: "test.auditor.token", url: "http://localhost:3000" },
  ]);
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: "test-auditor",
            email: "auditor@example.test",
            role: "auditor",
            institution_id: "test-institution",
            terms_agreed: true,
            must_change_password: false,
          },
        },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/templates");

  await expect(page).toHaveURL("http://localhost:3000/dashboard");
  await expect(page.getByRole("navigation", { name: "Dashboard sections" }).getByRole("link", { name: "Templates" })).toHaveCount(0);
});

test("registrars can generate a template batch through the authenticated API flow", async ({ page, isMobile }) => {
  test.skip(isMobile, "This verifies the desktop institution dashboard template flow.");

  await page.context().addCookies([
    { name: "access_token", value: "test.registrar.token", url: "http://localhost:3000" },
    { name: "csrf_token", value: "test.csrf.token", url: "http://localhost:3000" },
  ]);
  let csrfHeader: string | undefined;
  let jobPolls = 0;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: "test-registrar",
            email: "registrar@example.test",
            role: "registrar",
            institution_id: "test-institution",
            terms_agreed: true,
            must_change_password: false,
          },
        },
      });
    }
    if (path.endsWith("/templates/") && request.method() === "GET") {
      return route.fulfill({
        json: { success: true, data: [{ id: "template-1", name: "Degree Certificate", created_at: "2026-01-01", fields: [] }] },
      });
    }
    if (path.endsWith("/templates/template-1") && request.method() === "GET") {
      return route.fulfill({ json: { success: true, data: { id: "template-1", name: "Degree Certificate", fields: [] } } });
    }
    if (path.endsWith("/templates/template-1/generate") && request.method() === "POST") {
      csrfHeader = request.headers()["x-csrf-token"];
      return route.fulfill({ json: { success: true, data: { job_id: "job-1", message: "Bulk generation started" } } });
    }
    if (path.endsWith("/templates/jobs/job-1")) {
      jobPolls += 1;
      return route.fulfill({ json: { success: true, data: { status: "completed", success: 1, failed: 0, details: [] } } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/templates");
  await page.getByRole("link", { name: "Generate", exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "holders.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("holder_name\nTest Holder\n"),
  });
  await page.getByRole("button", { name: "Start Generation" }).click();

  await expect(page.getByRole("heading", { name: "Generation Complete" })).toBeVisible();
  expect(csrfHeader).toBe("test.csrf.token");
  expect(jobPolls).toBeGreaterThan(0);
});

test("registrars see plan guidance without requesting administrator-only billing data", async ({ page, isMobile }) => {
  test.skip(isMobile, "This verifies the desktop institution dashboard template screen.");

  await page.context().addCookies([
    { name: "access_token", value: "test.registrar.token", url: "http://localhost:3000" },
  ]);
  let billingRequests = 0;
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: "test-registrar",
            email: "registrar@example.test",
            role: "registrar",
            institution_id: "test-institution",
            terms_agreed: true,
            must_change_password: false,
          },
        },
      });
    }
    if (path.endsWith("/institutions/billing")) billingRequests += 1;
    if (path.endsWith("/templates/")) {
      return route.fulfill({ status: 403, json: { detail: "Template generation is only available on Professional or Enterprise tiers." } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/templates");

  await expect(page.getByRole("heading", { name: "Plan access required" })).toBeVisible();
  await expect(page.getByText("Ask your institution administrator to review the subscription.")).toBeVisible();
  expect(billingRequests).toBe(0);
});
