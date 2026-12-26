import { expect, test, type Page } from "@playwright/test";

const user = { id: "test-admin", email: "admin@example.test", role: "super_admin", institution_id: null, terms_agreed: true, must_change_password: false };
const envelope = (data: unknown) => ({ success: true, data, error: null, request_id: "browser-test" });

async function assertNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test("admin MFA accepts recovery step and reports invalid codes", async ({ page }) => {
  let signedIn = false;
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/login")) return route.fulfill({ json: envelope({ mfa_required: true, mfa_challenge_token: "test-challenge-token" }) });
    if (path.endsWith("/auth/mfa/verify")) {
      if (route.request().postDataJSON().code !== "123456") return route.fulfill({ status: 401, json: { success: false, error: { message: "Invalid verification code or recovery code" } } });
      signedIn = true;
      return route.fulfill({ headers: { "Set-Cookie": "access_token=test.access.token; Path=/; HttpOnly; SameSite=Lax" }, json: envelope({ user }) });
    }
    if (path.endsWith("/auth/me") && signedIn) return route.fulfill({ json: envelope(user) });
    return route.fulfill({ status: path.includes("/auth/") ? 401 : 503, json: { success: false, error: { message: "Unavailable in this isolated browser test" } } });
  });
  await page.goto("/dvs-admin");
  await page.getByLabel(/^Email/).fill(user.email);
  await page.getByLabel(/^Password/).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Verification or recovery code").fill("000000");
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Invalid verification code" })).toBeVisible();
  await page.getByLabel("Verification or recovery code").fill("123456");
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "DDVS Admin Console" })).toBeVisible();
  await assertNoOverflow(page);
});

test("refresh-only cookie renews access before rendering the admin console", async ({ page, context }) => {
  let refreshed = false;
  await context.addCookies([{ name: "refresh_token", value: "test.refresh.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/refresh")) {
      refreshed = true;
      return route.fulfill({ headers: { "Set-Cookie": "access_token=test.access.token; Path=/; HttpOnly; SameSite=Lax" }, json: envelope({}) });
    }
    if (path.endsWith("/auth/me")) return route.fulfill(refreshed ? { json: envelope(user) } : { status: 401, json: { success: false } });
    return route.fulfill({ status: 503, json: { success: false } });
  });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "DDVS Admin Console" })).toBeVisible();
  expect(refreshed).toBe(true);
  await expect(page).toHaveURL(/\/admin$/);
});

test("temporary server failure offers retry without redirecting to login", async ({ page, context }) => {
  let unavailable = true;
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me") && !unavailable) return route.fulfill({ json: envelope(user) });
    return route.fulfill({ status: 503, json: { success: false, error: { message: "Temporarily unavailable" } } });
  });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "We could not check your session" })).toBeVisible();
  await expect(page).toHaveURL(/\/admin$/);
  await assertNoOverflow(page);
  unavailable = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("heading", { name: "DDVS Admin Console" })).toBeVisible();
});

test("the sign-in form appears even when the session check gets no answer", async ({ page }) => {
  await page.route("**/api/v1/**", route => new URL(route.request().url()).pathname.endsWith("/auth/me")
    ? new Promise<void>(() => { /* the server never answers */ })
    : route.fulfill({ status: 503, json: { success: false } }));
  await page.goto("/login");
  await expect(page.getByLabel(/^Password/)).toBeVisible({ timeout: 4000 });
  await assertNoOverflow(page);
});

test("a session confirmed late still leads to the dashboard", async ({ page, context }) => {
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async route => {
    if (!new URL(route.request().url()).pathname.endsWith("/auth/me")) return route.fulfill({ status: 503, json: { success: false } });
    await new Promise(done => setTimeout(done, 3500));
    return route.fulfill({ json: envelope({ ...user, role: "registrar", institution_id: "test-institution" }) });
  });
  await page.goto("/login");
  await expect(page.getByLabel(/^Password/)).toBeVisible({ timeout: 3000 });
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 10000 });
});
