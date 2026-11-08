import { expect, test } from "@playwright/test";

test.beforeEach(async ({ context }) => {
  // The pages work without the API (figures show zero); nothing here depends on it.
  await context.route("**/api/v1/**", (route) => route.fulfill({ status: 503, json: { success: false } }));
});

test("English is the default, and ENG / FRA / KIN switch the public pages for this tab only", async ({ page, context }) => {
  await page.goto("/");
  const switcher = page.getByRole("group", { name: "Language" });
  await expect(switcher).toBeVisible();
  await expect(switcher.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Official credentials. Independently verifiable.")).toBeVisible();

  await switcher.getByRole("button", { name: "Français" }).click();
  await expect(page.getByText("Des documents officiels. Vérifiables en toute indépendance.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");

  await page.reload(); // same tab: the choice stays
  await expect(page.getByText("Des documents officiels. Vérifiables en toute indépendance.")).toBeVisible();

  await page.getByRole("group", { name: "Langue" }).getByRole("button", { name: "Ikinyarwanda" }).click();
  await expect(page.getByText("Inyandiko zemewe. Zigenzurwa n'uwo ari we wese.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "rw");

  const fresh = await context.newPage(); // a new tab, like a new visit: back to English
  await fresh.goto("/");
  await expect(fresh.getByText("Official credentials. Independently verifiable.")).toBeVisible();
  await expect(fresh.getByRole("group", { name: "Language" }).getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
});

test("the switcher is only shown on pages that are translated, and the header fits a phone", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("group", { name: "Language" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  await page.goto("/login");
  await expect(page.getByRole("group", { name: "Language" })).toHaveCount(0);
});
