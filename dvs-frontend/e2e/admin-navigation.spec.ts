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
    await expect(nav.getByRole("link")).toHaveCount(13);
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
