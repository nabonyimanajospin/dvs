import { expect, test, type Page } from "@playwright/test";

const OLD_ID = "KLI-CRT-2026-0001";
const NEW_ID = "KLI-CRT-2026-0002";

const BASE = {
  institution_name: "Kigali Learning Institute",
  holder_name: "A**** M*******",
  document_type: "Crt",
  issue_year: 2026,
};

/** Answer the verification API from fixed records, and remember every address the page asked for. */
async function fakeRegistry(page: Page, records: Record<string, object>) {
  const asked: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    asked.push(`${url.pathname}${url.search}`);
    if (url.pathname.endsWith("/verification/verify-file")) {
      return route.fulfill({ json: { success: true, data: records["verify-file"] } });
    }
    const id = decodeURIComponent(url.pathname.split("/verification/")[1] ?? "");
    if (records[id]) return route.fulfill({ json: { success: true, data: records[id] } });
    return route.fulfill({ status: 503, json: { success: false } });
  });
  return asked;
}

test("a replaced document says so and leads to the corrected one", async ({ page }) => {
  const asked = await fakeRegistry(page, {
    [OLD_ID]: { ...BASE, status: "REPLACED", public_document_id: OLD_ID, replaced_by: NEW_ID, details_locked: true,
      reason: "The institution issued a corrected version of this document, so this one is no longer valid." },
    [NEW_ID]: { ...BASE, status: "VERIFIED", public_document_id: NEW_ID },
  });

  await page.goto(`/verify/${OLD_ID}`);
  await expect(page.getByRole("heading", { name: "This document has been replaced." })).toBeVisible();
  await expect(page.getByText(NEW_ID)).toBeVisible();

  await page.getByRole("link", { name: "Check the new document" }).click();
  await expect(page).toHaveURL(new RegExp(`/verify/${NEW_ID}\\?via=id$`));
  await expect(page.getByRole("heading", { name: "This record is genuine." })).toBeVisible();

  // Opened directly (a printed QR code or a shared link), then followed from the page.
  expect(asked).toContain(`/api/v1/verification/${OLD_ID}?via=link`);
  expect(asked).toContain(`/api/v1/verification/${NEW_ID}?via=id`);
});

test("a typed ID is recorded as typed", async ({ page }) => {
  const asked = await fakeRegistry(page, { [NEW_ID]: { ...BASE, status: "VERIFIED", public_document_id: NEW_ID } });
  await page.goto("/verify");
  await page.getByRole("textbox", { name: "Document ID" }).fill(NEW_ID);
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This record is genuine." })).toBeVisible();
  expect(asked).toContain(`/api/v1/verification/${NEW_ID}?via=id`);
});

test("a re-saved copy of a real document is explained plainly, with a check by number", async ({ page }) => {
  await fakeRegistry(page, {
    "verify-file": { status: "TAMPERED", public_document_id: OLD_ID, file_differs: true,
      reason: "This file is not the exact file DDVS issued." },
    [OLD_ID]: { ...BASE, status: "VERIFIED", public_document_id: OLD_ID },
  });

  await page.goto("/verify");
  await page.getByRole("tab", { name: "By PDF Upload" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "forwarded.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 a forwarded copy"),
  });

  await expect(page.getByRole("heading", { name: "This file is not the exact file that was issued." })).toBeVisible();
  await expect(page.getByText("re-saved or compressed")).toBeVisible();

  await page.getByRole("link", { name: "Check this document by its number" }).click();
  await expect(page).toHaveURL(new RegExp(`/verify/${OLD_ID}\\?via=id$`));
  await expect(page.getByRole("heading", { name: "This record is genuine." })).toBeVisible();
});

test("a print copy is called a print copy, not an altered file, and each document in it can be checked", async ({ page }) => {
  await fakeRegistry(page, {
    "verify-file": { status: "PRINT_COPY", public_document_id: OLD_ID, document_ids: [OLD_ID, NEW_ID],
      reason: "This is a DDVS print copy." },
    [NEW_ID]: { ...BASE, status: "VERIFIED", public_document_id: NEW_ID },
  });

  await page.goto("/verify");
  await page.getByRole("tab", { name: "By PDF Upload" }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "to_print.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 a print copy"),
  });

  await expect(page.getByRole("heading", { name: "This is a print copy, not an issued file." })).toBeVisible();
  await expect(page.getByText("Does not match")).toHaveCount(0);
  const list = page.getByRole("region", { name: "Documents in this print copy" });
  await expect(list.getByRole("link")).toHaveCount(2);

  await list.getByRole("link", { name: new RegExp(NEW_ID) }).click();
  await expect(page).toHaveURL(new RegExp(`/verify/${NEW_ID}\\?via=id$`));
  await expect(page.getByRole("heading", { name: "This record is genuine." })).toBeVisible();
});
