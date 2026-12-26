import { expect, test, type Page } from "@playwright/test";

/** What every page shares: one way back that works, and a help button that never covers anything. */
async function signIn(page: Page, role: "super_admin" | "registrar") {
  const user = role === "super_admin"
    ? { id: "u1", email: "root@example.test", role, institution_id: null, terms_agreed: true, must_change_password: false }
    : { id: "u2", email: "reg@example.test", role, institution_id: "i1", institution_status: "approved", institution_name: "Test College", terms_agreed: true, must_change_password: false };
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { success: true, data: user } });
    if (path.endsWith("/documents")) return route.fulfill({ json: { success: true, data: { items: [], total: 0, limit: 50, offset: 0 } } });
    if (path.endsWith("/admin/institutions/inst-9")) {
      return route.fulfill({ json: { success: true, data: {
        id: "inst-9", name: "Paused College", code: "PAUSE", official_email: "p@example.test", status: "suspended", users: [],
        website: null, logo_url: null, holder_label: "Student", terms_agreed_at: null, signing_key_created_at: null, created_at: "2026-01-01T00:00:00",
        stats: { documents: 0, active_documents: 0, revoked_documents: 0, disputed_documents: 0, students: 0, users: 0 },
      } } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });
}

test("an institution's page goes back to the list it was opened from", async ({ page }) => {
  await signIn(page, "super_admin");
  await page.goto("/admin/institutions/inst-9?from=suspended");
  const back = page.getByRole("link", { name: /back to/i });
  await expect(back).toHaveCount(1);
  await expect(back).toHaveAttribute("href", "/admin?tab=suspended");
  await back.click();
  await expect(page).toHaveURL(/\/admin\?tab=suspended$/);
  await expect(page.getByRole("heading", { name: "Suspended Institutions", exact: true })).toBeVisible();
});

test("an unknown list name falls back to the approved institutions", async ({ page }) => {
  await signIn(page, "super_admin");
  await page.goto("/admin/institutions/inst-9?from=//evil.example");
  await expect(page.getByRole("link", { name: /back to/i })).toHaveAttribute("href", "/admin?tab=approved");
});

for (const [width, height] of [[375, 740], [768, 1024], [1366, 768]]) {
  test(`the help button is part of the page and covers nothing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await signIn(page, "registrar");
    await page.goto("/dashboard/documents");
    const button = page.getByRole("button", { name: "Want to talk to admin?" });
    await expect(button.filter({ visible: true })).toHaveCount(1);
    const visible = button.filter({ visible: true });
    // Not floating: neither the button nor its row is fixed over the page.
    expect(await visible.evaluate((el) => {
      const row = el.parentElement as HTMLElement;
      return [getComputedStyle(el).position, getComputedStyle(row).position].includes("fixed");
    })).toBe(false);
    // Nothing covers it, the phone's bottom tab bar included.
    await visible.scrollIntoViewIfNeeded();
    if (width < 1024) await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => visible.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return el === top || el.contains(top) ? "clear" : `covered by ${top?.outerHTML.slice(0, 200)}`;
    })).toBe("clear");
    await visible.click();
    await expect(page.getByRole("dialog").getByLabel("Subject")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}
