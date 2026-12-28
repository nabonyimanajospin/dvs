import { expect, test } from "@playwright/test";

const REGISTERED = "KLI-CRT-2026-00AB";

test("a number typed in small letters opens the genuine document, and its code is asked for by the registered number", async ({ page }) => {
  const asked: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    if (path.includes("/verification/")) asked.push(path.split("/verification/")[1]);
    if (path.endsWith("/otp/request")) {
      return route.fulfill({ json: { success: true, data: { otp_requested: true, challenge_id: "challenge-1" } } });
    }
    // Like the server: whatever way it was typed, the answer carries the registered number.
    if (path.toUpperCase().endsWith(`/VERIFICATION/${REGISTERED}`)) {
      return route.fulfill({ json: { success: true, data: {
        status: "VERIFIED", public_document_id: REGISTERED, institution_name: "Kigali Learning Institute",
        holder_name: "A**** M*******", document_type: "CRT", issue_year: 2026, details_locked: true, otp_available: true,
      } } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/verify");
  await page.locator("#document-id-input").fill(REGISTERED.toLowerCase());
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This record is genuine." })).toBeVisible();
  await expect(page.getByText(REGISTERED, { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: /code/i }).first().click();
  await expect.poll(() => asked).toContain(`${REGISTERED}/otp/request`);
});
