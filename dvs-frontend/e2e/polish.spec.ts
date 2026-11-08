import { expect, test, type Page } from "@playwright/test";

const ADMIN = { id: "u1", email: "admin@example.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false };

async function signIn(page: Page, user: Record<string, unknown>, handler: (path: string, method: string, body: string | null) => unknown | undefined) {
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { success: true, data: user } });
    const answer = handler(path, request.method(), request.postData());
    if (answer !== undefined) return route.fulfill({ json: answer as object });
    return route.fulfill({ status: 503, json: { success: false } });
  });
}

test("revoking a document takes two deliberate steps and nothing is sent until the second", async ({ page, isMobile }) => {
  const revoked: string[] = [];
  await signIn(page, ADMIN, (path, method) => {
    if (path.endsWith("/revoke") && method === "POST") { revoked.push(path); return { success: true, data: { status: "revoked" } }; }
    if (path.endsWith("/documents")) {
      return {
        success: true,
        data: { total: 1, limit: 50, offset: 0, items: [{ id: "d1", public_document_id: "KLI-CRT-2026-0001", holder_name: "Aline Mukamana", document_type: "CRT", department: "Technology", issue_year: 2026, grade_class: null, status: "active", created_at: new Date().toISOString(), stamped_pdf_key: "k" }] },
      };
    }
    return undefined;
  });
  await page.goto("/dashboard/documents");
  if (isMobile) {
    // On a phone, revoking is a rare, risky action, so it sits behind the row's "⋯" menu.
    await page.getByRole("button", { name: "More actions for Aline Mukamana" }).click();
    await page.getByRole("menuitem", { name: "Revoke" }).click();
  } else {
    await page.getByRole("button", { name: "Revoke" }).first().click();
  }
  await page.getByPlaceholder(/reason for revocation/i).fill("Issued by mistake");
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByText("Are you sure? This cannot be undone.")).toBeVisible();
  await expect(page.getByText("Your reason: Issued by mistake")).toBeVisible();
  expect(revoked).toHaveLength(0);

  await page.getByRole("button", { name: "Go back" }).click(); // a second thought costs nothing
  await expect(page.getByPlaceholder(/reason for revocation/i)).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Yes, revoke this document" }).click();
  await expect.poll(() => revoked.length).toBe(1);
});

test("the verification cards add up to the total and a card filters the list", async ({ page }) => {
  const asked: string[] = [];
  await signIn(page, ADMIN, (path) => {
    if (path.endsWith("/documents/verifications")) return undefined;
    return undefined;
  });
  await page.unroute("**/api/v1/**");
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) return route.fulfill({ json: { success: true, data: ADMIN } });
    if (url.pathname.endsWith("/documents/verifications")) {
      asked.push(url.searchParams.get("outcome") ?? "");
      return route.fulfill({
        json: { success: true, data: { total: 162, limit: 50, offset: 0, items: [], summary: { total: 162, verified: 107, not_found: 0, revoked: 8, tampered: 34, disputed: 13, expired: 0, other: 0 } } },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });
  await page.goto("/dashboard/verifications");
  const cards = page.getByLabel("Verification results summary");
  await expect(cards.getByText("Tampered")).toBeVisible();
  const numbers = await cards.locator("p.text-3xl").allInnerTexts();
  const [total, ...parts] = numbers.map(Number);
  expect(parts.reduce((sum, value) => sum + value, 0)).toBe(total);

  await cards.getByRole("button", { name: /Tampered/ }).click();
  await expect.poll(() => asked.includes("TAMPERED")).toBe(true);
});

test("team users: one tidy line per person, risky actions behind the menu, nothing wraps", async ({ page, isMobile }) => {
  await signIn(page, ADMIN, (path) => {
    if (path.endsWith("/institutions/users")) {
      return {
        success: true,
        data: {
          actor_is_primary_admin: true, delegations: [],
          users: [
            { id: "u1", email: "admin@example.test", role: "institution_admin", is_active: true, is_primary_admin: true, created_at: "2026-04-23T08:00:00" },
            { id: "u2", email: "registrar@example.test", role: "registrar", is_active: true, is_primary_admin: false, created_at: "2026-04-24T08:00:00" },
          ],
        },
      };
    }
    return undefined;
  });
  await page.goto("/dashboard/users");
  await expect(page.locator("td span.break-all", { hasText: "registrar@example.test" })).toBeVisible();
  await expect(page.locator("td span", { hasText: /^Administrator$/ })).toBeVisible();
  await expect(page.getByText("You", { exact: true }).first()).toBeVisible();

  // The delegation form says what it does and has real limits.
  await expect(page.getByLabel("Who gets the powers?")).toBeVisible();
  await expect(page.getByRole("button", { name: "1 week" })).toBeVisible();
  const until = page.getByLabel("Until when?");
  await page.getByRole("button", { name: "1 week" }).click();
  await expect(until).not.toHaveValue("");

  await page.getByRole("button", { name: "More actions for registrar@example.test" }).click();
  await expect(page.getByRole("menuitem", { name: "Disable account" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Remove from institution" })).toBeVisible();
  // The primary administrator has no destructive actions at all.
  await expect(page.getByRole("button", { name: "More actions for admin@example.test" })).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `sideways scroll (${isMobile ? "phone" : "desktop"})`).toBeLessThanOrEqual(1);
});

test("a platform administrator with a temporary password is taken to choose their own", async ({ page }) => {
  await signIn(page, { id: "s1", email: "admin@dvs.rw", role: "super_admin", institution_id: null, terms_agreed: true, must_change_password: true }, (path) => {
    if (path.endsWith("/auth/mfa/status")) return { success: true, data: { mfa_enabled: false, recovery_codes_remaining: 0 } };
    return undefined;
  });
  await page.goto("/admin");
  await expect(page).toHaveURL(/tab=security/);
  await expect(page.getByText("You are signed in with a temporary password")).toBeVisible();
  await expect(page.getByLabel("Temporary password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Change password" })).toBeDisabled();
});
