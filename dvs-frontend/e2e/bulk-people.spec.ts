import { expect, test, type Page } from "@playwright/test";

/**
 * Uploading a class when real life happens: somebody is not on the register yet, somebody has no email, some files are
 * photos, one document fails. Every one of these is solved on the page itself, and no work is lost on the way.
 */

const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://localhost:3000";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

function proposal(filename: string, decision: string, extra: Record<string, unknown> = {}) {
  return {
    filename, sha256: filename, extracted_name: null, extracted_student_number: null, document_type: "CRT", document_type_label: "Certificate",
    decision, confidence: 0, student_number: null, student_name: null, student_email: null, reason: "", alternatives: [], ...extra,
  };
}

type Options = { sameName?: boolean; failSecond?: boolean };

async function mockApi(page: Page, options: Options = {}) {
  const seen = { students: [] as Record<string, unknown>[], emails: [] as string[], assignments: [] as Record<string, unknown>[][], itemChanges: [] as Record<string, unknown>[], uploads: [] as string[] };
  const students = [
    { id: "1", student_number: "S-001", full_name: "Aline Mukamana", email: "aline@example.com", department: "Technology" },
    { id: "2", student_number: "S-002", full_name: "Jean Habimana", email: null, department: "Arts" },
  ];
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const ok = (data: unknown) => route.fulfill({ json: { success: true, data } });
    if (path.endsWith("/auth/me")) {
      return ok({ id: "u1", email: "admin@example.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false });
    }
    if (path.endsWith("/documents/allowance")) return ok({ applies: true, kind: "plan", plan_name: "Starter", limit: 150, used: 10, remaining: 140, days_left: 20, blocked: false });
    if (path.endsWith("/documents/bulk/match")) {
      return ok({
        students,
        proposals: [
          proposal("aline.pdf", "matched", { student_number: "S-001" }),
          proposal("jean.png", "matched", { student_number: "S-002" }),
          proposal("eric.pdf", "unmatched", { extracted_name: "Eric Niyonzima", reason: "This name is not on the register. A new person is not created from a certificate." }),
        ],
      });
    }
    if (path.endsWith("/documents/bulk/stamp-preview")) return route.fulfill({ status: 200, contentType: "application/pdf", body: PDF });
    if (path.endsWith("/documents/bulk/register-matched")) {
      const rows = JSON.parse(request.postData()?.match(/name="assignments"\r\n\r\n([^\r]+)/)?.[1] ?? "[]") as Record<string, unknown>[];
      seen.assignments.push(rows);
      const failing = options.failSecond && seen.assignments.length === 1 ? 2 : 0;
      const registered = rows.flatMap((row, index) => (index + 1 === failing ? [] : [{
        row: index + 1, holder_name: String(row.student_number), document_type: "CRT", department: "T", issue_year: 2026, grade_class: null,
        public_document_id: `KLI-CRT-2026-000${index + 1}`, qr_public_url: null, status: "active", verification_pin: row.create_pin ? "482913" : null,
      }]));
      const failed = failing ? [{ row: failing, error: "Already registered as KLI-CRT-2026-0009", filename: rows[failing - 1].filename }] : [];
      return ok({ total: rows.length, registered_count: registered.length, failed_count: failed.length, matched_students: 0, new_students: 0, registered, failed });
    }
    if (/\/students\/[^/]+\/email$/.test(path)) {
      seen.emails.push(String((request.postDataJSON() as { email: string }).email));
      return ok({ id: "2", email: seen.emails[0] });
    }
    if (path.endsWith("/students") && request.method() === "POST") {
      const body = request.postDataJSON() as Record<string, unknown>;
      seen.students.push(body);
      return ok({ ...body, id: "3", student_number: "S-003", department: null });
    }
    if (path.endsWith("/students")) {
      const found = options.sameName ? [{ id: "9", student_number: "S-009", full_name: "NIYONZIMA Eric", department: "Arts", has_email: true }] : [];
      return ok({ items: found, total: found.length, limit: 20, offset: 0 });
    }
    if (path.endsWith("/students/9") || path.endsWith("/students/3")) return ok({ id: "9", student_number: "S-009", full_name: "NIYONZIMA Eric", email: "eric@example.com", department: "Arts" });
    // A saved batch with one document that fits nobody.
    const counts = { certificates: 1, registered: 0, matched: seen.itemChanges.length, need_confirming: 0, need_person: seen.itemChanges.length ? 0 : 1, left_out: 0, matched_with_email: 0, matched_without_email: seen.itemChanges.length };
    const batch = {
      id: "b1", name: "Class of 2026", status: "needs_attention", version: 3, default_document_type: "CRT", default_department: "Arts", default_issue_year: 2026,
      notify_holders: true, holders_with_email: 240, holders_without_email: 5, will_email: 240, department_warning: null, analysis_error: null, upload_notices: [],
      recipient_count: 0, conflict_count: 0, conflicts: [], match_counts: counts, expires_at: null, created_at: null,
    };
    const item = { id: "i1", file_id: "f1", filename: "scan.pdf", text_status: "no_text", recipient_id: null, recipient_name: null, student_number: null, document_type: "CRT", department: "Arts", grade_class: null, issue_year: 2026, match_status: "unresolved", reason: "This is a scan.", detail: null, candidates: [], warnings: [] };
    if (path.endsWith("/batches")) return ok({ batches: options.sameName ? [batch] : [] });
    if (path.endsWith("/batches/b1")) return ok(batch);
    if (path.endsWith("/batches/b1/items")) return ok({ total: 1, limit: 8, offset: 0, counts, items: [item] });
    if (path.endsWith("/batches/b1/items/i1")) {
      seen.itemChanges.push(request.postDataJSON() as Record<string, unknown>);
      return ok({ item: { ...item, recipient_id: "r1", recipient_name: "NIYONZIMA Eric", student_number: "S-009", match_status: "confirmed", reason: "Confirmed by user" }, counts: { ...counts, matched: 1, need_person: 0 } });
    }
    if (path.endsWith("/batches/b1/files")) {
      seen.uploads.push(request.postData() ?? "");
      return ok({ accepted: [{ id: "f1", filename: "scan.pdf" }], skipped: [], version: 4, status: "analyzing", analysis_started: true });
    }
    if (path.endsWith("/files/f1")) return route.fulfill({ status: 200, contentType: "application/pdf", body: PDF });
    return route.fulfill({ status: 503, json: { success: false } });
  });
  return seen;
}

async function shot(page: Page, name: string, isMobile: boolean | undefined) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${isMobile ? "phone" : "desktop"}-people-${name}.png`, fullPage: true });
}

async function fits(page: Page, where: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `page scrolls sideways at: ${where}`).toBeLessThanOrEqual(1);
}

async function upload(page: Page) {
  await page.goto("/dashboard/documents/bulk");
  await page.locator('input[type="file"]').setInputFiles([
    { name: "aline.pdf", mimeType: "application/pdf", buffer: PDF },
    { name: "jean.png", mimeType: "image/png", buffer: PNG },
    { name: "eric.pdf", mimeType: "application/pdf", buffer: PDF },
  ]);
  await expect(page.getByRole("button", { name: /^All 3/ })).toBeVisible();
}

async function addEric(page: Page) {
  await page.getByRole("button", { name: "Add Eric Niyonzima as a new person" }).click();
  const form = page.getByRole("group", { name: "Add a new person" });
  await expect(form.getByLabel("Full name *")).toHaveValue("Eric Niyonzima"); // read from the document, not typed again
  await form.getByRole("button", { name: "Add and use this person" }).click();
  await expect(form.getByText(/Please fill in the program or course, the level/)).toBeVisible();
  await form.getByLabel("Email *").fill("eric@example.com");
  await form.getByLabel("Program / Course *").fill("Welding");
  await form.getByLabel("Level *").selectOption("Certificate");
  await form.getByRole("button", { name: "Add and use this person" }).click();
}

test("a new person and a person without an email are both solved on the page, and the PIN is shown once", async ({ page, isMobile }) => {
  const seen = await mockApi(page);
  await upload(page);
  const next = page.getByRole("button", { name: "Add QR codes →" });
  await expect(next).toBeDisabled();
  await shot(page, "1-new-person", isMobile);
  await addEric(page);
  await expect(page.getByRole("button", { name: /^Ready 3/ })).toBeVisible();
  expect(seen.students).toHaveLength(1);
  expect(seen.students[0]).toMatchObject({ full_name: "Eric Niyonzima", program: "Welding", level: "Certificate" });

  const missing = page.getByRole("region", { name: "People without an email" });
  await expect(missing.getByText("1 person has no email.")).toBeVisible();
  await expect(next).toBeDisabled(); // it used to fail only after the last step
  await fits(page, "missing emails");
  await shot(page, "2-no-email", isMobile);
  await missing.getByRole("button", { name: "Create a PIN", exact: true }).click();
  await expect(missing).toHaveCount(0);
  await next.click();
  await page.getByRole("button", { name: "Preview documents →" }).click();
  await expect(page.locator("td").filter({ hasText: /^PIN$/ })).toBeVisible();
  await page.getByLabel(/I confirm that these document records are authorized/).check();
  await page.getByRole("button", { name: /^Generate 3 documents/ }).click();

  await expect(page.getByTestId("batch-pin")).toHaveText("482913");
  await fits(page, "pins");
  await shot(page, "3-pins", isMobile);
  expect(seen.assignments[0].map((row) => row.create_pin)).toEqual([undefined, true, undefined]);

  // Leaving before the PINs are copied is asked about.
  let asked = "";
  page.once("dialog", (dialog) => { asked = dialog.message(); void dialog.dismiss(); });
  await page.getByRole("link", { name: "Open the register", exact: true }).click();
  expect(asked).toContain("PINs");
  await expect(page.getByTestId("batch-pin")).toBeVisible();
});

test("an email can be added on the spot, and a photo is shown", async ({ page }) => {
  const seen = await mockApi(page);
  await upload(page);
  await page.getByLabel("Email of Jean Habimana").fill("jean@example.com");
  await page.getByRole("button", { name: "Save email" }).click();
  await expect(page.getByRole("region", { name: "People without an email" })).toHaveCount(0);
  expect(seen.emails).toEqual(["jean@example.com"]);
  await page.getByRole("button", { name: "Review", exact: true }).nth(1).click();
  await expect(page.getByRole("img", { name: "jean.png" })).toBeVisible();
});

test("somebody with the same name is offered before a second entry is made", async ({ page }) => {
  const seen = await mockApi(page, { sameName: true });
  await upload(page);
  await addEric(page);
  await expect(page.getByText("Somebody with this name is already on the register. Is it the same person?")).toBeVisible();
  expect(seen.students).toHaveLength(0);
  await page.getByRole("button", { name: "Yes, use NIYONZIMA Eric · S-009" }).click();
  await expect(page.getByRole("button", { name: /^Ready 3/ })).toBeVisible();
  expect(seen.students).toHaveLength(0);
});

test("work is not lost by looking at another way of uploading or by a link", async ({ page }) => {
  await mockApi(page);
  await upload(page);
  await page.getByRole("button", { name: /Spreadsheet import/ }).click();
  await expect(page.getByText(/Your work under “Match certificates” is still there/)).toBeVisible();
  await page.getByRole("button", { name: "Go back to it" }).click();
  await expect(page.getByRole("button", { name: /^All 3/ })).toBeVisible();

  let asked = "";
  page.once("dialog", (dialog) => { asked = dialog.message(); void dialog.dismiss(); });
  await page.getByRole("link", { name: "Register One by One" }).click();
  expect(asked).toContain("not saved");
  await expect(page.getByRole("button", { name: /^All 3/ })).toBeVisible();
});

test("after a failure only the failed document is sent again", async ({ page }) => {
  const seen = await mockApi(page, { failSecond: true });
  await upload(page);
  await page.getByRole("button", { name: "Create a PIN", exact: true }).click();
  await page.getByRole("button", { name: "Leave out the 1 unmatched" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Leave out 1" }).click();
  const generate = async (label: RegExp) => {
    await page.getByRole("button", { name: "Add QR codes →" }).click();
    await page.getByRole("button", { name: "Preview documents →" }).click();
    await page.getByLabel(/I confirm that these document records are authorized/).check();
    await page.getByRole("button", { name: label }).click();
  };
  await generate(/^Generate 2 documents/);
  await page.getByRole("button", { name: "Back to the batch to fix these" }).click();
  await expect(page.getByRole("button", { name: /^Needs a choice 1/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Ready 0/ })).toBeVisible();
  await page.getByRole("button", { name: "Choose person" }).click();
  await expect(page.getByText(/This person already has this document/)).toBeVisible();
  await page.getByLabel("Document type").selectOption("DEG");
  await page.getByRole("button", { name: /Jean Habimana/ }).click();
  await generate(/^Generate 1 document/);
  await expect(page.getByTestId("batch-pin")).toBeVisible();
  expect(seen.assignments[1].map((row) => [row.filename, row.document_type])).toEqual([["jean.png", "DEG"]]);
});

test("a saved batch: a document that fits nobody can be given to anyone on the register", async ({ page, isMobile }) => {
  const seen = await mockApi(page, { sameName: true });
  await page.goto("/dashboard/documents/bulk");
  await page.getByRole("button", { name: /Class of 2026/ }).click();
  await expect(page.getByText("Needs a person", { exact: true })).toBeVisible();
  await page.getByLabel("Search the student register").fill("eric");
  await fits(page, "saved batch");
  await shot(page, "4-saved", isMobile);
  await page.getByRole("button", { name: /NIYONZIMA Eric/ }).click();
  await expect(page.locator("p").filter({ hasText: /^NIYONZIMA Eric$/ })).toBeVisible();
  expect(seen.itemChanges).toEqual([{ student_id: "9", match_status: "confirmed" }]);
  // Only the people whose document is going out are counted, not the whole list (240 with an email here).
  await page.getByRole("button", { name: "5 Approve" }).click();
  await expect(page.getByText("1 matched person has no email in this batch.")).toBeVisible();
  await expect(page.getByText(/^0 matched holders have an email address/)).toBeVisible();
});

test("a saved batch: choosing files really sends them", async ({ page }) => {
  const seen = await mockApi(page, { sameName: true });
  await page.goto("/dashboard/documents/bulk");
  await page.getByRole("button", { name: /Class of 2026/ }).click();
  await page.getByRole("button", { name: "2 Documents" }).click();
  await page.getByLabel("Documents", { exact: true }).setInputFiles([{ name: "scan.pdf", mimeType: "application/pdf", buffer: PDF }]);
  await expect(page.getByText("Needs a person", { exact: true })).toBeVisible();
  expect(seen.uploads).toHaveLength(1);
  expect(seen.uploads[0]).toContain('filename="scan.pdf"');
});

test("one by one: a search that finds nobody leads straight to adding that person", async ({ page }) => {
  await mockApi(page);
  await page.goto("/dashboard/documents/new");
  await page.getByLabel("Search for a registered person").fill("Eric Niyonzima");
  await page.getByRole("button", { name: "Add “Eric Niyonzima” as a new person" }).click();
  await expect(page.getByLabel("Full Name *")).toHaveValue("Eric Niyonzima");
});
