import { expect, test } from "@playwright/test";

/**
 * When the operator requires two-step sign-in, a platform administrator without it is taken straight to the
 * Security page, no other administrator data is requested (the server would refuse it), and once MFA is on the
 * administrator is released to the normal console.
 */

const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://localhost:3000";
const CODES = Array.from({ length: 10 }, (_, i) => `abcd-ef${i}0-1234`);

test("an administrator without MFA is sent to Security, sets it up, and is then released", async ({ page }) => {
  let enrolled = false;
  const adminCalls: string[] = [];
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: "root", email: "admin@example.test", role: "super_admin", institution_id: null, terms_agreed: true,
            must_change_password: false, mfa_enabled: enrolled, must_enroll_mfa: !enrolled,
          },
        },
      });
    }
    if (path.endsWith("/auth/mfa/status")) {
      return route.fulfill({ json: { success: true, data: { mfa_enabled: enrolled, recovery_codes_remaining: enrolled ? 10 : 0 } } });
    }
    if (path.endsWith("/auth/mfa/enroll") && request.method() === "POST") {
      return route.fulfill({ json: { success: true, data: { provisioning_uri: "otpauth://totp/DDVS:root?secret=ABC", recovery_codes: CODES, message: "ok" } } });
    }
    if (path.endsWith("/auth/mfa/confirm")) {
      enrolled = true;
      return route.fulfill({ json: { success: true, data: { status: "mfa_enabled", message: "ok" } } });
    }
    if (path.includes("/admin/")) {
      adminCalls.push(path);
      return route.fulfill({ status: enrolled ? 200 : 403, json: { success: enrolled, data: enrolled ? {} : null, error: { message: "Two-step sign-in is required" } } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/admin");
  await expect(page).toHaveURL(/tab=security/);
  await expect(page.getByRole("alert").filter({ hasText: "Set up two-step sign-in to continue" })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(adminCalls, "no administrator data is requested while MFA is missing").toEqual([]);

  await page.getByPlaceholder("Confirm it is you").fill("a-password-it-is");
  await page.getByRole("button", { name: "Set up Two-Factor Authentication" }).click();
  await expect(page.getByText("Step 2: Save your emergency recovery codes")).toBeVisible();
  await expect(page.getByText(CODES[0])).toBeVisible();

  await page.getByPlaceholder("123456").fill("123456");
  await page.getByRole("button", { name: "Activate Two-Factor" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "Set up two-step sign-in to continue" })).toHaveCount(0);

  // Released: the rest of the console opens, loads its data, and is not sent back to Security.
  await page.goto("/admin?tab=overview");
  await expect.poll(() => adminCalls.length, { message: "the console loads its data once MFA is on" }).toBeGreaterThan(0);
  await expect(page).toHaveURL(/tab=overview/);
});
