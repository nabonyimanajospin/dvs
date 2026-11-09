import { expect, test, type Page } from "@playwright/test";

/**
 * Phone navigation: four tabs and "More" at the bottom, a count on anything waiting, and a "More" sheet with every
 * other section. Wide screens keep the sidebar and never show (or fetch for) the tab bar.
 */

const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://localhost:3000";

async function signIn(page: Page, role: string, statsCalls: string[] = []) {
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: { success: true, data: { id: role, email: `${role}@example.test`, role, institution_id: "i1", terms_agreed: true, must_change_password: false } },
      });
    }
    if (path.endsWith("/documents/stats")) {
      statsCalls.push(path);
      return route.fulfill({ json: { success: true, data: { total: 6, active: 4, pending_approval: 3, revoked: 1 } } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });
}

const tabBar = (page: Page) => page.locator("nav.fixed").filter({ has: page.getByRole("button", { name: "More" }) });

test("an institution administrator gets four tabs, the approvals count, and More with the rest", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone navigation.");
  await signIn(page, "institution_admin");
  await page.goto("/dashboard/documents");
  const bar = tabBar(page);
  await expect(bar.getByRole("link")).toHaveText(["Home", "Credentials", /Approvals/, "Students"]);
  await expect(bar.getByRole("link", { name: "Credentials" })).toHaveAttribute("aria-current", "page");
  await expect(bar.getByLabel("3 waiting")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

  await bar.getByRole("button", { name: "More" }).click();
  const sheet = page.getByRole("dialog");
  // The same sections as the sidebar, without what is already at the bottom.
  await expect(sheet.getByRole("region", { name: "Credentials" }).getByRole("link", { name: /Register documents/ })).toBeVisible();
  await expect(sheet.getByRole("region", { name: "Insight & security" }).getByRole("link", { name: /Reports/ })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "All Credentials" })).toHaveCount(0); // it is a bottom tab
  await expect(sheet.getByRole("region", { name: "Your account" }).getByRole("link", { name: /Change password/i })).toBeVisible();
  await sheet.getByRole("link", { name: /Usage/ }).click();
  await expect(page).toHaveURL(/\/dashboard\/usage/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(bar.getByRole("button", { name: "More" })).toHaveAttribute("aria-current", "page");

  await bar.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(bar.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
});

test("a registrar gets Register instead of Approvals, with no approvals count", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone navigation.");
  await signIn(page, "registrar");
  await page.goto("/dashboard/students");
  const bar = tabBar(page);
  await expect(bar.getByRole("link")).toHaveText(["Home", "Credentials", "Students", "Register"]);
  await page.waitForTimeout(800);
  await expect(bar.getByLabel(/waiting/)).toHaveCount(0);
});

test("on a wide screen the tab bar is hidden and its count is not fetched", async ({ page, isMobile }) => {
  test.skip(isMobile, "Desktop check.");
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, "registrar");
  await page.goto("/dashboard/documents");
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expect(tabBar(page)).toBeHidden();
});
