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

  // The platform administrator's sign-in is in English only, whatever was chosen before.
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "Français" }).click();
  await page.goto("/dvs-admin");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Language" })).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

const RECORD = {
  status: "VERIFIED",
  public_document_id: "KLI-CRT-2026-0001",
  institution_name: "Kigali Learning Institute",
  holder_name: "A**** M*******",
  document_type: "CRT",
  issue_year: 2026,
  signature_verified: true,
  details_locked: true,
  otp_available: true,
};

test("the verify pages, the result and the paper check follow the chosen language", async ({ page, context }) => {
  await context.unroute("**/api/v1/**");
  await context.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/verification/KLI-CRT-2026-0001")) return route.fulfill({ json: { success: true, data: RECORD } });
    if (path.endsWith("/verification/public/institutions")) {
      return route.fulfill({ json: { success: true, data: [{ name: "Kigali Learning Institute", code: "KLI", website: null, logo_url: null, holder_label: "" }] } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/verify");
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "Français" }).click();
  await expect(page.getByRole("heading", { name: "Vérifier un document" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Par envoi du PDF" })).toBeVisible();

  await page.goto("/verify/KLI-CRT-2026-0001");
  await expect(page.getByRole("heading", { name: "Cet enregistrement est authentique." })).toBeVisible();
  await expect(page.getByText("Les détails complets sont protégés")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vous avez une copie papier ? Vérifiez qu'elle correspond" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Vérifier le papier" })).toBeVisible();

  await page.getByRole("group", { name: "Langue" }).getByRole("button", { name: "Ikinyarwanda" }).click();
  await expect(page.getByRole("heading", { name: "Iyi nyandiko yanditswe ni umwimerere." })).toBeVisible();

  await page.goto("/trust");
  await expect(page.getByRole("heading", { name: "Icyizere n'umutekano" })).toBeVisible();
  await page.goto("/institutions");
  await expect(page.getByRole("heading", { name: "Ibigo byemewe" })).toBeVisible();
  await expect(page.getByText("Ikigo 1 cyemewe")).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
