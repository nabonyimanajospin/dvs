import { expect, test, type Page } from "@playwright/test";

const INSTITUTION_ADMIN = {
  id: "test-institution-admin",
  email: "admin@example.test",
  role: "institution_admin",
  institution_id: "test-institution",
  terms_agreed: true,
  must_change_password: false,
};

async function signInAs(page: Page, user: Record<string, unknown>) {
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { success: true, data: user } });
    if (path.includes("/admin/institutions/")) return route.fulfill({ json: { success: true, data: [] } });
    return route.fulfill({ status: 503, json: { success: false } });
  });
}

test("institution sidebar opens while the pointer is over it, closes when it leaves, and a click never holds it open", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop sidebar is replaced by the mobile dashboard navigation.");
  await signInAs(page, INSTITUTION_ADMIN);
  await page.setViewportSize({ width: 1400, height: 900 }); // wide screen: still starts as the rail
  await page.goto("/dashboard");

  const sidebar = page.locator("aside").filter({ has: page.getByRole("navigation", { name: "Dashboard sections" }) });
  const nav = page.getByRole("navigation", { name: "Dashboard sections" });
  await expect(sidebar).toHaveCSS("width", "72px");
  await expect(nav.getByRole("link", { name: "All Credentials" })).toHaveAttribute("title", "All Credentials");

  await sidebar.hover();
  await expect(sidebar).toHaveCSS("width", "240px");
  await page.mouse.move(900, 400);
  await expect(sidebar).toHaveCSS("width", "72px");

  // Click a link, then move away: the clicked link must not keep the menu open on the next page.
  await sidebar.hover();
  await nav.getByRole("link", { name: "All Credentials" }).click();
  await expect(page).toHaveURL(/\/dashboard\/documents/);
  await page.mouse.move(900, 400);
  await expect(sidebar).toHaveCSS("width", "72px");
});

test("the pin button keeps the sidebar open on every page, and a second click closes it at once", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop sidebar is replaced by the mobile dashboard navigation.");
  await signInAs(page, INSTITUTION_ADMIN);
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("/dashboard");
  const sidebar = page.locator("aside").filter({ has: page.getByRole("navigation", { name: "Dashboard sections" }) });

  await sidebar.hover();
  await sidebar.getByRole("button", { name: "Keep navigation open" }).click();
  await page.mouse.move(900, 400);
  await expect(sidebar).toHaveCSS("width", "240px");
  await page.goto("/dashboard/documents"); // still pinned on another page
  await expect(sidebar).toHaveCSS("width", "240px");

  const collapse = sidebar.getByRole("button", { name: "Collapse navigation" });
  await expect(collapse).toHaveAttribute("aria-pressed", "true");
  await collapse.click(); // the pointer is still over the menu: it closes anyway
  await expect(sidebar).toHaveCSS("width", "72px");
  await page.reload();
  await expect(sidebar).toHaveCSS("width", "72px");
});

test("the admin console sidebar behaves the same way", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop sidebar is replaced by the mobile admin navigation.");
  await signInAs(page, { ...INSTITUTION_ADMIN, id: "test-super", role: "super_admin", institution_id: null });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/admin");

  const sidebar = page.locator("aside").filter({ has: page.getByRole("navigation", { name: "Administration", exact: true }) });
  await expect(sidebar).toHaveCSS("width", "72px");
  await sidebar.hover();
  await expect(sidebar).toHaveCSS("width", "240px");
  await page.mouse.move(900, 400);
  await expect(sidebar).toHaveCSS("width", "72px");

  await sidebar.hover();
  await sidebar.getByRole("button", { name: "Keep navigation open" }).click();
  await page.mouse.move(900, 400);
  await expect(sidebar).toHaveCSS("width", "240px");
  await sidebar.getByRole("button", { name: "Collapse navigation" }).click();
  await expect(sidebar).toHaveCSS("width", "72px");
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

  await expect(page).toHaveURL(/\/dashboard$/);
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
    if (/\/templates\/?$/.test(path) && request.method() === "GET") {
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
  let studentPortalRequests = 0;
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
    if (path.includes("/student-portal/")) studentPortalRequests += 1;
    if (path.endsWith("/institutions/billing")) billingRequests += 1;
    if (/\/templates\/?$/.test(path)) {
      return route.fulfill({ status: 403, json: { detail: "Template generation is only available on the Growth and Institutional plans." } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/templates");

  await expect(page.getByRole("heading", { name: "Plan access required" })).toBeVisible();
  await expect(page.getByText("Ask your institution administrator to review the subscription.")).toBeVisible();
  expect(billingRequests).toBe(0);
  expect(studentPortalRequests).toBe(0);
  await expect(page).toHaveURL(/\/dashboard\/templates/);
});

test("institution templates page stays signed in when templates load successfully", async ({ page, isMobile }) => {
  test.skip(isMobile, "This verifies the desktop institution dashboard template screen.");

  await page.context().addCookies([
    { name: "access_token", value: "test.admin.token", url: "http://localhost:3000" },
  ]);
  let studentPortalRequests = 0;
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
    if (path.includes("/student-portal/")) {
      studentPortalRequests += 1;
      return route.fulfill({ status: 401, json: { detail: "Could not validate student credentials" } });
    }
    if (/\/templates\/?$/.test(path)) {
      return route.fulfill({
        json: { success: true, data: [{ id: "template-1", name: "Degree Certificate", created_at: "2026-01-01" }] },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/templates");

  await expect(page.getByRole("heading", { name: "Document Templates" })).toBeVisible();
  await expect(page.getByText("Degree Certificate")).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/templates/);
  expect(studentPortalRequests).toBe(0);
});

test("bulk document flow requires its PDF archive and explains saved partial results", async ({ page, isMobile }) => {
  test.skip(isMobile, "This verifies the desktop institution bulk-import screen.");

  await page.context().addCookies([
    { name: "access_token", value: "test.admin.token", url: "http://localhost:3000" },
  ]);
  let bulkRequests = 0;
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
    if (path.endsWith("/documents/bulk")) {
      bulkRequests += 1;
      return route.fulfill({
        json: {
          success: true,
          data: {
            total: 2,
            registered_count: 1,
            failed_count: 1,
            registered: [{
              row: 1,
              holder_name: "Test Holder",
              document_type: "DEG",
              department: "Computer Science",
              issue_year: 2026,
              grade_class: null,
              public_document_id: "TEST-DEG-2026-001",
              status: "pending_approval",
              qr_public_url: null,
            }],
            failed: [{ row: 2, error: "PDF not found in ZIP." }],
            matched_students: 0,
            new_students: 0,
          },
        },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/documents/bulk");
  // The page opens on "Match certificates"; this test covers the spreadsheet import.
  await page.getByRole("button", { name: /Spreadsheet import/ }).click();
  const files = page.locator('input[type="file"]');
  await expect(files.nth(1)).toHaveAttribute("required", "");
  await files.nth(0).setInputFiles({
    name: "documents.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("holder_name,document_type,department,issue_year,pdf_filename\n"),
  });
  await files.nth(1).setInputFiles({
    name: "documents.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("mock zip archive"),
  });

  await page.getByRole("button", { name: /Preview Batch/ }).click();
  await expect(page.getByText("Preview only: no records have been saved.")).toBeVisible();
  await page.getByText("I confirm that these document records are authorized for issuance.").click();
  await page.getByRole("button", { name: "Confirm & Register" }).click();
  await page.waitForTimeout(1000);
  const resultText = await page.locator("body").innerText();
  expect(resultText).toContain("Partial import completed");
  expect(resultText).toContain("1 document(s) were saved and 1 row(s) failed");
  expect(resultText).toContain("PDF not found in ZIP.");
  expect(bulkRequests).toBe(2);
});
