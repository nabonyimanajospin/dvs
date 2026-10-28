import { expect, test } from "@playwright/test";

// 1x1 transparent PNG, standing in for the server's QR picture.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

test("a registrar can switch on two-step sign-in: password, QR and key, recovery codes, then the code", async ({ page, context }) => {
  let enabled = false;
  const calls: string[] = [];
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    if (path.endsWith("/auth/me")) {
      return route.fulfill({ json: { success: true, data: { id: "u1", email: "registrar@example.test", role: "registrar", institution_id: "i1", terms_agreed: true, must_change_password: false } } });
    }
    if (path.endsWith("/auth/mfa/status")) return route.fulfill({ json: { success: true, data: { mfa_enabled: enabled, recovery_codes_remaining: 10 } } });
    if (path.endsWith("/auth/mfa/enroll") && method === "POST") {
      calls.push(`enroll:${route.request().postDataJSON().current_password}`);
      return route.fulfill({
        json: {
          success: true,
          data: {
            provisioning_uri: "otpauth://totp/DDVS:registrar@example.test?secret=ABCDEFGHIJKLMNOP&issuer=DDVS",
            qr_png_base64: PNG,
            manual_key: "ABCD EFGH IJKL MNOP",
            recovery_codes: Array.from({ length: 10 }, (_, i) => `CODE-000${i}`),
          },
        },
      });
    }
    if (path.endsWith("/auth/mfa/confirm")) {
      calls.push(`confirm:${route.request().postDataJSON().code}`);
      enabled = true;
      return route.fulfill({ json: { success: true, data: { status: "mfa_enabled" } } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/two-step");
  await expect(page.getByRole("heading", { name: "Add a second step to sign-in" })).toBeVisible();
  const start = page.getByRole("button", { name: "Set up two-step sign-in" });
  await expect(start).toBeDisabled(); // needs the password first
  await page.getByLabel("Your password, to start").fill("My-Password-123");
  await start.click();

  await expect(page.getByRole("heading", { name: "Set up two-step sign-in" })).toBeVisible();
  await expect(page.getByRole("img", { name: /QR code to add this account/ })).toBeVisible();
  await expect(page.getByText("ABCD EFGH IJKL MNOP")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open in my authenticator app" })).toHaveAttribute("href", /^otpauth:\/\/totp\//);
  await expect(page.getByText("CODE-0000")).toBeVisible();

  const activate = page.getByRole("button", { name: "Switch it on" });
  await expect(activate).toBeDisabled();
  await page.getByLabel("6-digit code").fill("12a3456"); // letters are dropped, six digits are kept
  await expect(page.getByLabel("6-digit code")).toHaveValue("123456");
  await activate.click();

  await expect(page.getByRole("heading", { name: "Two-step sign-in is on" })).toBeVisible();
  expect(calls).toEqual(["enroll:My-Password-123", "confirm:123456"]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("turning it off asks for the password in a masked field", async ({ page, context }) => {
  let disabledWith = "";
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({ json: { success: true, data: { id: "u1", email: "admin@example.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false } } });
    }
    if (path.endsWith("/auth/mfa/status")) return route.fulfill({ json: { success: true, data: { mfa_enabled: !disabledWith, recovery_codes_remaining: 7 } } });
    if (path.endsWith("/auth/mfa/enroll") && route.request().method() === "DELETE") {
      disabledWith = route.request().postDataJSON().current_password;
      return route.fulfill({ json: { success: true, data: { status: "mfa_disabled" } } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/two-step");
  await expect(page.getByRole("heading", { name: "Two-step sign-in is on" })).toBeVisible();
  await expect(page.getByText("7")).toBeVisible();
  await page.getByRole("button", { name: "Turn off two-step sign-in" }).click();
  const field = page.getByLabel("Your password");
  await expect(field).toHaveAttribute("type", "password");
  await field.fill("My-Password-123");
  await page.getByRole("button", { name: "Turn off", exact: true }).click();
  await expect.poll(() => disabledWith).toBe("My-Password-123");
  await expect(page.getByRole("heading", { name: "Add a second step to sign-in" })).toBeVisible();
});
