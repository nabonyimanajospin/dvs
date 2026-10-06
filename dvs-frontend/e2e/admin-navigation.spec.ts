import { expect, test } from "@playwright/test";

test("admin sections remain reachable and follow browser history", async ({ page, context, isMobile }) => {
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3100" }]);
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("/auth/me")
      ? { id: "test-admin", email: "admin@example.test", role: "super_admin", institution_id: null, terms_agreed: true, must_change_password: false }
      : path.includes("/admin/institutions/") ? [] : null;
    return route.fulfill(data === null
      ? { status: 503, json: { success: false } }
      : { json: { success: true, data } });
  });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "DDVS Admin Console" })).toBeVisible();
  if (isMobile) {
    await page.getByLabel("Admin section").selectOption("pending");
  } else {
    const nav = page.getByRole("navigation", { name: "Administration", exact: true });
    await expect(nav.getByRole("link")).toHaveCount(14);
    await nav.getByRole("link", { name: "Pending applications" }).click();
  }
  await expect(page).toHaveURL(/tab=pending$/);
  await expect(page.getByRole("heading", { name: "Pending Institutions", exact: true })).toBeVisible();
  await expect(page.getByText("All caught up", { exact: true })).toBeVisible();
  // Closed action dialogs must not spill their contents below the page.
  await expect(page.getByRole("heading", { name: "Delete Institution", exact: true })).not.toBeVisible();

  if (isMobile) {
    await page.getByLabel("Admin section").selectOption("approved");
  } else {
    await page.getByRole("navigation", { name: "Administration", exact: true }).getByRole("link", { name: "Approved institutions", exact: true }).click();
  }
  await expect(page.getByRole("heading", { name: "Approved Institutions", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Pending Institutions", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin$/);
  if (isMobile) await expect(page.getByLabel("Admin section")).toHaveValue("overview");
  else await expect(page.getByRole("navigation", { name: "Administration", exact: true }).getByRole("link", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("archived institutions tab is in the admin nav and renders", async ({ page, context, isMobile }) => {
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3100" }]);
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("/auth/me")
      ? { id: "test-admin", email: "admin@example.test", role: "super_admin", institution_id: null, terms_agreed: true, must_change_password: false }
      : path.includes("/admin/institutions/") ? [] : null;
    return route.fulfill(data === null
      ? { status: 503, json: { success: false } }
      : { json: { success: true, data } });
  });
  await page.goto("/admin?tab=archived");
  const nav = page.getByRole("navigation", { name: "Administration", exact: true });
  await expect(nav.getByRole("link", { name: "Archived institutions", exact: true })).toBeVisible();
  if (!isMobile) {
    await expect(nav.getByRole("link", { name: "Archived institutions", exact: true })).toHaveAttribute("aria-current", "page");
  }
  await expect(page.getByRole("heading", { name: "Archived Institutions", exact: true })).toBeVisible();
});

test("archived institution row offers Restore with a confirmation", async ({ page, context }) => {
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3100" }]);
  const row = { id: "arch-1", name: "Archived Test College", code: "ARCH1", official_email: "a@example.org", status: "archived", created_at: "2026-01-01T00:00:00" };
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("/auth/me")
      ? { id: "test-admin", email: "admin@example.test", role: "super_admin", institution_id: null, terms_agreed: true, must_change_password: false }
      : path.endsWith("/admin/institutions/archived") ? [row]
      : path.includes("/admin/institutions/") ? [] : null;
    return route.fulfill(data === null
      ? { status: 503, json: { success: false } }
      : { json: { success: true, data } });
  });
  await page.goto("/admin?tab=archived");
  await expect(page.getByText("Archived Test College").first()).toBeVisible();
  await page.getByRole("button", { name: "Restore", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Restore Institution", exact: true })).toBeVisible();
  await expect(page.getByText(/returns to Suspended/)).toBeVisible();
});

test("audit filters are applied by the API and the CSV export follows them", async ({ page, context }) => {
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3100" }]);
  const log = (id: number, action: string) => ({
    id, actor_user_id: null, actor_role: "super_admin", action, target_type: "institution",
    target_id: "inst-2", metadata_json: null, created_at: "2026-10-06T10:00:00", chain_hash: null,
  });
  const auditRequests: string[] = [];
  const exportRequests: string[] = [];
  await page.route("**/api/v1/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/admin/audit-logs/export")) {
      exportRequests.push(url.search);
      return route.fulfill({ status: 200, contentType: "text/csv", body: "Log ID\n1\n" });
    }
    if (path.endsWith("/admin/audit-logs")) {
      auditRequests.push(url.search);
      return route.fulfill({ json: { success: true, data: { total: 2, limit: 50, offset: 0, items: [log(2, "institution.approve"), log(1, "auth.login.success")] } } });
    }
    const data = path.endsWith("/auth/me")
      ? { id: "test-admin", email: "admin@example.test", role: "super_admin", institution_id: null, terms_agreed: true, must_change_password: false }
      : path.endsWith("/admin/audit-logs/actions") ? ["auth.login.success", "institution.approve"]
      : path.endsWith("/admin/institutions/all") ? [
          { id: "inst-1", name: "Alpha College", code: "ALPHA", official_email: "a@example.org", status: "approved", created_at: "2026-01-01T00:00:00" },
          { id: "inst-2", name: "Beta Institute", code: "BETA", official_email: "b@example.org", status: "suspended", created_at: "2026-01-01T00:00:00" },
        ]
      : path.includes("/admin/institutions/") ? [] : null;
    return route.fulfill(data === null
      ? { status: 503, json: { success: false } }
      : { json: { success: true, data } });
  });
  await page.goto("/admin?tab=audit");
  const institution = page.locator("#audit-filter-institution");
  await expect(institution).toBeVisible();
  await expect(institution.locator("option")).toHaveCount(3); // "All institutions" + 2
  await expect(page.locator("#audit-filter-action option")).toHaveCount(3); // "All actions" + 2 server-side actions

  const withInstitution = page.waitForRequest(r => r.url().includes("/admin/audit-logs?") && r.url().includes("institution_id=inst-2"));
  await institution.selectOption("inst-2");
  await withInstitution;

  const withBoth = page.waitForRequest(r => r.url().includes("institution_id=inst-2") && r.url().includes("action=institution.approve") && r.url().includes("offset=0"));
  await page.locator("#audit-filter-action").selectOption("institution.approve");
  await withBoth;
  await expect(page.getByText(/matching entries/).first()).toBeVisible();

  const exportRequest = page.waitForRequest(r => r.url().includes("/admin/audit-logs/export"));
  await page.getByRole("button", { name: /Export CSV/ }).click();
  const exported = new URL((await exportRequest).url());
  expect(exported.searchParams.get("institution_id")).toBe("inst-2");
  expect(exported.searchParams.get("action")).toBe("institution.approve");
  expect(exportRequests.length).toBeGreaterThan(0);
  expect(auditRequests.some(s => s.includes("institution_id=inst-2") && s.includes("action=institution.approve"))).toBe(true);

  // Clearing the filters goes back to an unfiltered request.
  const cleared = page.waitForRequest(r => r.url().includes("/admin/audit-logs?") && !r.url().includes("institution_id") && !r.url().includes("action="));
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await cleared;
});

test("public footer is styled and ends the page without stray controls", async ({ page }) => {
  await page.route("**/api/v1/**", route => route.fulfill({ status: 503, json: { success: false } }));
  await page.goto("/");
  const footer = page.locator("footer");
  await footer.scrollIntoViewIfNeeded();
  await expect(footer.getByRole("link", { name: "Institution sign-in" })).toBeVisible();
  const layout = await footer.evaluate(element => ({
    background: getComputedStyle(element).backgroundColor,
    end: element.getBoundingClientRect().bottom + scrollY,
    height: document.documentElement.scrollHeight,
    width: document.documentElement.scrollWidth,
    viewport: innerWidth,
  }));
  expect(layout.background).toBe("rgb(12, 27, 42)");
  expect(Math.abs(layout.height - layout.end)).toBeLessThanOrEqual(2);
  expect(layout.width).toBeLessThanOrEqual(layout.viewport);
});
