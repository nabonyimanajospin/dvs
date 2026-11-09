import { expect, test, type Page } from "@playwright/test";

/**
 * The institution sidebar is grouped like the platform console's, and the platform administrator has one search box
 * (a round button that opens into a field) that finds institutions, users and documents and goes straight to them.
 */

const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://localhost:3000";

async function signIn(page: Page, role: string, answer: (path: string, url: URL) => unknown = () => undefined) {
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) {
      return route.fulfill({ json: { success: true, data: {
        id: "u1", email: `${role}@example.test`, role, institution_id: role === "super_admin" ? null : "i1",
        terms_agreed: true, must_change_password: false, mfa_enabled: true,
      } } });
    }
    const data = answer(url.pathname, url);
    return data ? route.fulfill({ json: { success: true, data } }) : route.fulfill({ status: 503, json: { success: false } });
  });
}

test("the institution sidebar is grouped, and each role sees only its own groups", async ({ page, isMobile }) => {
  test.skip(isMobile, "The sidebar is the wide-screen navigation; phones use the tab bar.");
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, "institution_admin");
  await page.goto("/dashboard");
  const nav = page.getByRole("navigation", { name: "Dashboard sections" });
  await expect(nav.getByText("Credentials", { exact: true })).toBeAttached();
  for (const label of ["Workspace", "Credentials", "People", "Insight & security"]) {
    await expect(nav.getByText(label, { exact: true })).toBeAttached();
  }
  await expect(nav.getByRole("link")).toHaveCount(12); // every section is still there

  await page.context().clearCookies();
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await signIn(page, "auditor");
  await page.goto("/dashboard");
  const auditorNav = page.getByRole("navigation", { name: "Dashboard sections" });
  await expect(auditorNav.getByRole("link", { name: "Reports" })).toBeAttached();
  await expect(auditorNav.getByText("People", { exact: true })).toHaveCount(0); // nothing there for an auditor
});

test("the platform search opens from its circle and goes straight to what was found", async ({ page }) => {
  const asked: string[] = [];
  await signIn(page, "super_admin", (path, url) => {
    if (path.endsWith("/admin/search")) {
      asked.push(url.searchParams.get("q") ?? "");
      return {
        institutions: [{ id: "inst-1", name: "Kigali Learning Institute", code: "KLI", status: "approved" }],
        users: [{ id: "u9", email: "registrar@kli.ac.rw", role: "registrar", is_active: true, institution_name: "Kigali Learning Institute" }],
        documents: [{ public_document_id: "KLI-DEG-2026-0001", holder_name: "Aline Mukamana", document_type: "DEG", status: "active", institution_name: "Kigali Learning Institute" }],
      };
    }
    if (path.endsWith("/admin/documents")) return { items: [], total: 0, limit: 25, offset: 0 };
    return undefined;
  });
  await page.goto("/admin");

  await page.getByRole("button", { name: "Search the platform" }).click();
  const box = page.getByRole("combobox", { name: "Search institutions, users and documents" });
  await expect(box).toBeFocused();
  await box.fill("kli");
  const results = page.getByRole("listbox", { name: "Search results" });
  await expect(results.getByRole("group", { name: "Institutions" }).getByText("Kigali Learning Institute")).toBeVisible();
  await expect(results.getByRole("group", { name: "Users" }).getByText("registrar@kli.ac.rw")).toBeVisible();
  await expect(results.getByRole("group", { name: "Documents" }).getByText("KLI-DEG-2026-0001")).toBeVisible();
  expect(asked).toContain("kli");

  // Keyboard: down twice reaches the document, Enter opens the documents list already searched for it.
  await box.press("ArrowDown");
  await box.press("ArrowDown");
  await box.press("Enter");
  await expect(page).toHaveURL(/tab=documents&q=KLI-DEG-2026-0001/);
  await expect(page.getByRole("listbox", { name: "Search results" })).toHaveCount(0);
  await expect(page.locator('input[value="KLI-DEG-2026-0001"]').first()).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("Escape closes the platform search, and nothing is searched for one letter", async ({ page }) => {
  const asked: string[] = [];
  await signIn(page, "super_admin", (path, url) => {
    if (path.endsWith("/admin/search")) {
      asked.push(url.searchParams.get("q") ?? "");
      return { institutions: [], users: [], documents: [] };
    }
    return undefined;
  });
  await page.goto("/admin");
  await page.getByRole("button", { name: "Search the platform" }).click();
  const box = page.getByRole("combobox", { name: "Search institutions, users and documents" });
  await box.fill("k");
  await page.waitForTimeout(600);
  expect(asked).toEqual([]);
  await box.fill("kx");
  await expect(page.getByText("Nothing matches “kx”.")).toBeVisible();
  await box.press("Escape");
  await expect(page.getByRole("listbox", { name: "Search results" })).toHaveCount(0);
});
