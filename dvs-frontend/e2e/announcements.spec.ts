import { expect, test } from "@playwright/test";

const notice = (id: string, severity: string, title: string) => ({
  id, title, body: `Details for ${title}, long enough to be a real message.`, severity, audience: "public",
  created_at: new Date().toISOString(), expires_at: null, withdrawn_at: null,
});

test("the public site shows notices by severity; information can be closed, critical cannot", async ({ page }) => {
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/public/announcements")) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            items: [notice("a1", "critical", "Verification is slow today"), notice("a2", "info", "New: bulk issuing")],
            total: 2, limit: 3, offset: 0,
          },
        },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/verify");
  const critical = page.getByRole("alert").filter({ hasText: "Verification is slow today" });
  const info = page.getByRole("status").filter({ hasText: "New: bulk issuing" });
  await expect(critical).toBeVisible();
  await expect(info).toBeVisible();
  await expect(critical.getByRole("button", { name: /Dismiss/ })).toHaveCount(0);

  await info.getByRole("button", { name: /Dismiss/ }).click();
  await expect(info).toHaveCount(0);
  await page.reload();
  await expect(info).toHaveCount(0); // remembered on this device
  await expect(critical).toBeVisible(); // a critical notice always comes back

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
