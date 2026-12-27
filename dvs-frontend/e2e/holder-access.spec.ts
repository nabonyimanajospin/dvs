import { expect, test, type Page } from "@playwright/test";

/**
 * The full name, grades and PDF open only with a one-time code or a PIN. These are the screens around that rule:
 * the public page of a document nobody can open yet, adding an email or a PIN to an old document, and registering
 * a holder without an email.
 */

const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://localhost:3000";
const ID = "KLI-CRT-2026-0001";
const ok = (data: unknown) => ({ json: { success: true, data } });
const ITEM = {
  id: "d1", public_document_id: ID, holder_name: "Aline Mukamana", document_type: "CRT", department: "Technology", issue_year: 2026,
  grade_class: null, status: "active", created_at: "2026-01-10T08:00:00", stamped_pdf_key: "x.pdf", has_source_file: true, needs_holder_access: true,
};

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

test("a public result says plainly when the details cannot be opened yet, for a withdrawn document too", async ({ page }) => {
  await page.route("**/api/v1/**", (route) => !new URL(route.request().url()).pathname.includes("/verification/")
    ? route.fulfill({ status: 401, json: { success: false } })
    : route.fulfill(ok({
    status: "REVOKED", public_document_id: ID, institution_name: "Kigali Learning Institute", institution_email: "office@kli.example",
    holder_name: "A**** M*******", document_type: "CRT", issue_year: 2026, details_locked: true, otp_available: false, pin_available: false,
  })));
  await page.goto(`/verify/${ID}`);
  await expect(page.getByRole("heading", { name: "The details cannot be opened yet" })).toBeVisible();
  await expect(page.getByText("This credential is valid")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Email me a code" })).toHaveCount(0);
  await expect(page.locator("#verification-pin")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Contact Kigali Learning Institute" })).toBeVisible();
  await noSidewaysScroll(page);
});

test("an institution is told about old documents and can create a PIN, shown once", async ({ page }) => {
  let access = { email: false, pin: false, missing: true };
  const sent: unknown[] = [];
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/auth/me")) return route.fulfill(ok({ id: "u1", email: "office@kli.example", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false }));
    if (url.pathname.endsWith("/holder-access")) {
      sent.push(request.postDataJSON());
      access = { email: false, pin: true, missing: false };
      return route.fulfill(ok({ public_document_id: ID, access, verification_pin: "314159" }));
    }
    if (url.pathname.endsWith("/history")) {
      return route.fulfill(ok({
        document: { ...ITEM, expires_at: null, revoke_reason: null, is_signed: true, has_stamped_pdf: true, student_number: null },
        access, qr: { verify_url: `https://example.test/verify/${ID}` }, timeline: [], checks: { total: 0, last_checked_at: null, by_outcome: {} },
      }));
    }
    if (url.pathname.endsWith("/documents")) return route.fulfill(ok({ items: [ITEM], total: 1, limit: 50, offset: 0 }));
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "1 document needs an email or a PIN" })).toBeVisible();
  await noSidewaysScroll(page);
  const filtered = page.waitForRequest((r) => r.url().includes("needs_holder_access=true") && r.url().includes("limit=50"));
  await page.getByRole("link", { name: "Show it" }).click();
  await filtered;
  await expect(page.getByText("Needs email or PIN").first()).toBeVisible();
  await noSidewaysScroll(page);

  await page.goto(`/dashboard/documents/view?id=${ID}`);
  await expect(page.getByRole("heading", { name: "The holder cannot open this document yet" })).toBeVisible();
  await page.getByRole("button", { name: "Add email" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  expect(sent).toHaveLength(0);
  await page.getByRole("button", { name: "No email? Create a PIN" }).click();
  await expect(page.getByTestId("holder-pin")).toHaveText("314159");
  // The page reloads its data after the change; the PIN must stay readable, because it is never shown again.
  await expect(page.getByRole("heading", { name: "The holder opens this document with a PIN" })).toBeVisible();
  await expect(page.getByTestId("holder-pin")).toHaveText("314159");
  expect(sent).toEqual([{ create_pin: true }]);
  await noSidewaysScroll(page);
});

test("registering a holder without an email asks for a PIN and shows it", async ({ page }) => {
  let body = "";
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me")) return route.fulfill(ok({ id: "u1", email: "office@kli.example", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false }));
    if (path.endsWith("/documents") && request.method() === "POST") {
      body = request.postData() ?? "";
      return route.fulfill(ok({ public_document_id: ID, status: "pending_approval", has_source_file: false, qr_public_url: "", stamped_pdf_url: null, verification_pin: "271828" }));
    }
    if (path.endsWith("/students")) return route.fulfill(ok({ items: [], total: 0, limit: 20, offset: 0 }));
    return route.fulfill({ status: 503, json: { success: false } });
  });
  await page.goto("/dashboard/documents/new");
  await page.getByRole("button", { name: "Issue without profile" }).click();
  await page.getByLabel("Full Name *").fill("Eric Niyonzima");
  await page.getByRole("button", { name: /Next: Document Details/ }).click();
  await expect(page.getByText("Enter the holder's email, or tick the box to create a PIN.").first()).toBeVisible();
  await page.getByRole("checkbox", { name: /create a PIN/ }).check();
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: /Next: Document Details/ }).click();
  await page.getByLabel("Department or Program *").fill("Technology");
  await page.locator("select").filter({ has: page.locator('option[value="DEG"]') }).selectOption("DEG");
  await page.getByRole("button", { name: /Next: Upload PDF/ }).click();
  await page.getByRole("button", { name: /Create Pending Record/ }).click();
  await expect(page.getByTestId("holder-pin")).toHaveText("271828");
  expect(body).toContain("create_pin");
  await noSidewaysScroll(page);
});
