import { expect, test, type Page } from "@playwright/test";

/**
 * Phone layout guards. Long institution names and wide button rows once pushed pages past the
 * edge of a 360px screen, leaving buttons half off-screen. These check the real pages with hostile content.
 */

const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://localhost:3000";
const LONG_NAME = "The Very Reverend Doctor Professor Emeritus Memorial Polytechnic University of Applied Sciences and Technology of Central and Eastern Africa";

async function nothingBeyondTheScreen(page: Page, where: string) {
  const report = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const inScroller = (element: Element) => {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const overflow = getComputedStyle(parent).overflowX;
        if (overflow === "auto" || overflow === "scroll") return true;
      }
      return false;
    };
    const outside: string[] = [];
    document.querySelectorAll("body *").forEach((element) => {
      if (element.closest(".sr-only") || element.closest("thead")) return; // hidden helpers and stacked-table headers
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || style.position === "fixed") return;
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      if ((box.right > viewport + 1 || box.left < -1) && !inScroller(element) && outside.length < 5) {
        outside.push(`${element.tagName.toLowerCase()} «${(element.textContent || "").trim().slice(0, 40)}»`);
      }
    });
    return { sideways: document.documentElement.scrollWidth - viewport, outside };
  });
  expect(report.sideways, `page scrolls sideways at: ${where}`).toBeLessThanOrEqual(1);
  expect(report.outside, `content runs past the screen edge at: ${where}`).toEqual([]);
}

test("a very long institution name wraps inside its card on a phone", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout.");
  await page.route("**/api/v1/verification/public/institutions", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          { name: LONG_NAME, code: "LONG", website: "https://example.org", logo_url: null, holder_label: "Student" },
          { name: "Short College", code: "SC", website: null, logo_url: null, holder_label: "Student" },
        ],
      },
    }),
  );
  await page.goto("/institutions");
  await expect(page.getByText(LONG_NAME)).toBeVisible();
  await nothingBeyondTheScreen(page, "/institutions");

  // The whole name is readable, not cut off with an ellipsis.
  const cut = await page.getByText(LONG_NAME).evaluate((element) => element.scrollWidth > element.clientWidth + 1);
  expect(cut).toBe(false);

  // The apply button can be tapped and leads to the registration form.
  await page.getByRole("link", { name: /Apply to Join the Registry/ }).tap();
  await expect(page).toHaveURL(/\/register$/);
});

test("the document and report headers keep every button on screen on a phone", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone layout.");
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: { success: true, data: { id: "u1", email: "admin@example.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false } },
      });
    }
    if (path.endsWith("/documents")) return route.fulfill({ json: { success: true, data: { total: 0, limit: 50, offset: 0, items: [] } } });
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/documents");
  await expect(page.getByRole("link", { name: /^Bulk/ })).toBeVisible();
  await nothingBeyondTheScreen(page, "/dashboard/documents");
  const bulk = await page.getByRole("link", { name: /^Bulk/ }).boundingBox();
  expect(bulk!.x + bulk!.width).toBeLessThanOrEqual(page.viewportSize()!.width);

  await page.goto("/dashboard/reports");
  await expect(page.getByRole("button", { name: "Download" })).toBeVisible();
  await nothingBeyondTheScreen(page, "/dashboard/reports");
  await page.getByRole("button", { name: "Download" }).click(); // the menu opens on a tap and stays on the screen
  await expect(page.getByRole("menuitem", { name: /Print or save as PDF/ })).toBeVisible();
  await nothingBeyondTheScreen(page, "/dashboard/reports with the download menu open");
});
