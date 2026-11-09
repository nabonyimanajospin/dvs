import { expect, test } from "@playwright/test";

/**
 * Uploading a logo and then saving the settings must keep the uploaded logo. It is stored on DDVS as a path, which is
 * not a link to paste, so the link box stays empty for it; and a logo can be removed.
 */

const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://localhost:3000";
const STORED = "/assets/logos/0b7c1f2e-1111-4a2b-9c3d-123456789abc.png";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC", "base64");

test("an uploaded logo is kept when the settings are saved, and can be removed", async ({ page }) => {
  let current: string | null = null;
  const saved: Array<Record<string, unknown>> = [];
  const settings = () => ({
    id: "i1", name: "Logo College", code: "LGC", official_email: "office@logo.test", has_students: true, has_courses: true,
    has_grades: false, holder_label: "Student", default_evidence_type: "completion", default_qr_position: "bottom_right",
    logo_url: current, website: null, allow_public_pdf: false,
  });

  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: { success: true, data: { id: "u1", email: "admin@logo.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false } },
      });
    }
    if (path.endsWith("/institutions/settings/logo") && request.method() === "POST") {
      current = STORED;
      return route.fulfill({ json: { success: true, data: settings() } });
    }
    if (path.endsWith("/institutions/settings")) {
      if (request.method() === "PATCH") {
        const body = request.postDataJSON() as Record<string, unknown>;
        saved.push(body);
        if (typeof body.logo_url === "string") current = body.logo_url || null;
      }
      return route.fulfill({ json: { success: true, data: settings() } });
    }
    if (path.endsWith(".png")) return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/settings");
  await page.locator('input[type="file"][accept*="image/png"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText("Logo uploaded successfully.")).toBeVisible();

  const link = page.getByRole("textbox", { name: "Logo link" });
  await expect(link).toHaveValue("");
  await expect(link).toHaveAttribute("placeholder", "Using your uploaded logo");

  await page.getByRole("button", { name: "Save Settings" }).click();
  await expect(page.getByText("Institution settings saved successfully.")).toBeVisible();
  expect(saved.at(-1)?.logo_url).toBe(STORED);

  await page.getByRole("button", { name: "Remove logo" }).click();
  await page.getByRole("button", { name: "Save Settings" }).click();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved.at(-1)?.logo_url).toBe("");
  await expect(page.getByRole("button", { name: "Remove logo" })).toHaveCount(0);
});
