import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/**", (route) => route.fulfill({ status: 503, json: { success: false } }));
});

test("the home page shows a clearly labelled example that can be closed, and it stays closed", async ({ page, isMobile }) => {
  test.skip(isMobile, "The example is shown on wide screens only; phones go straight to the actions.");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");

  const demo = page.getByRole("complementary", { name: "An example of how verification works" });
  await expect(demo).toBeVisible();
  await expect(demo.getByText("Example only · not a real document")).toBeVisible();

  await demo.getByRole("button", { name: "Hide this example" }).click();
  await expect(demo).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "DDVS" })).toBeVisible();
  await expect(demo).toHaveCount(0); // remembered on this device
});

test("with reduced motion the example does not move: it shows the finished result", async ({ page, isMobile }) => {
  test.skip(isMobile, "The example is shown on wide screens only.");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");

  const demo = page.getByRole("complementary", { name: "An example of how verification works" });
  await expect(demo.getByText("Valid — document is authentic")).toBeVisible();
  const before = await demo.innerText();
  await page.waitForTimeout(3500);
  expect(await demo.innerText()).toBe(before);
});

test("on a phone the example is not shown and the page does not scroll sideways", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Phone check only.");
  await page.goto("/");
  await expect(page.getByRole("complementary", { name: "An example of how verification works" })).toBeHidden();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
