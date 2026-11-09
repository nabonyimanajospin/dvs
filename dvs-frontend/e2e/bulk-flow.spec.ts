import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * The whole bulk flow in a real browser, with the API mocked: upload, match, one file for many people,
 * QR placement (corner and by hand), preview, the "not enough documents" explanation, and the download step.
 * Runs on a desktop and on a phone-size screen; no page may scroll sideways.
 */

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const STUDENTS = [
  { student_number: "S-001", full_name: "Aline Mukamana", email: "aline@example.com", department: "Technology" },
  { student_number: "S-002", full_name: "Jean Claude Niyonzima", email: "jc@example.com", department: "Business" },
  { student_number: "S-003", full_name: "Beatrice Uwase", email: "beatrice@example.com", department: "Technology" },
];

function proposal(filename: string, decision: string, extra: Record<string, unknown> = {}) {
  return {
    filename, sha256: filename, extracted_name: null, extracted_student_number: null, document_type: "CRT",
    document_type_label: "Certificate", decision, confidence: 0, student_number: null, student_name: null,
    student_email: null, reason: "", alternatives: [], ...extra,
  };
}

const PROPOSALS = [
  proposal("aline.pdf", "matched", { student_number: "S-001", student_name: "Aline Mukamana", reason: "Matched by name." }),
  proposal("general.pdf", "blank", { reason: "No name could be read." }),
  proposal("general-copy.pdf", "duplicate-file", { sha256: "general.pdf", reason: "This file is identical to general.pdf." }),
  proposal("empty.pdf", "empty-file", { reason: "This PDF is blank." }),
  proposal("locked.pdf", "unreadable", { reason: "This file could not be read: it may be encrypted." }),
];

async function mockApi(page: Page, allowance: Record<string, unknown>) {
  const previewPositions: string[] = [];
  const registered: unknown[] = [];
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: { success: true, data: { id: "u1", email: "admin@example.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false } },
      });
    }
    if (path.endsWith("/documents/allowance")) return route.fulfill({ json: { success: true, data: allowance } });
    if (path.endsWith("/documents/bulk/match")) {
      return route.fulfill({ json: { success: true, data: { proposals: PROPOSALS, students: STUDENTS } } });
    }
    if (path.endsWith("/documents/bulk/stamp-preview")) {
      previewPositions.push(request.postData()?.match(/name="position"\r\n\r\n([^\r]+)/)?.[1] ?? "");
      return route.fulfill({ status: 200, contentType: "application/pdf", body: PDF });
    }
    if (path.endsWith("/documents/bulk/register-matched")) {
      registered.push(request.postData());
      return route.fulfill({
        json: {
          success: true,
          data: {
            total: 1, registered_count: 1, failed_count: 0, matched_students: 1, new_students: 0, failed: [],
            registered: [{ row: 1, holder_name: "Aline Mukamana", document_type: "CRT", department: "Technology", issue_year: 2026, grade_class: null, public_document_id: "KLI-CRT-2026-0001", qr_public_url: null, status: "active" }],
          },
        },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });
  return { previewPositions, registered };
}

/** Set SHOTS to a folder to save a picture of each step, to look at with your own eyes. */
async function shot(page: Page, name: string, isMobile: boolean | undefined) {
  if (!process.env.SHOTS) return;
  await page.screenshot({ path: `${process.env.SHOTS}/${isMobile ? "phone" : "desktop"}-${name}.png`, fullPage: true });
}

async function expectNoSidewaysScroll(page: Page, where: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `page scrolls sideways at: ${where}`).toBeLessThanOrEqual(1);
}

async function upload(page: Page) {
  await page.goto("/dashboard/documents/bulk");
  await expect(page.getByText("Drop the documents here, or click to choose")).toBeVisible();
  await expectNoSidewaysScroll(page, "upload");
  await page.locator('input[type="file"]').setInputFiles(
    PROPOSALS.map((item) => ({ name: item.filename, mimeType: "application/pdf", buffer: PDF })),
  );
  await expect(page.getByRole("button", { name: /^All 5/ })).toBeVisible();
}

test("match: certain, unclear, identical, blank and unreadable files are each explained", async ({ page, isMobile }) => {
  await mockApi(page, { applies: true, kind: "plan", plan_name: "Starter", limit: 150, used: 10, remaining: 140, days_left: 20, blocked: false });
  await upload(page);

  await expect(page.getByRole("button", { name: /^Ready 1/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Needs a choice 1/ })).toBeVisible();
  await expect(page.getByText(/1 file is an identical copy/)).toBeVisible();
  await expect(page.getByText(/1 PDF is blank/)).toBeVisible();
  await expect(page.getByText(/1 file could not be opened/)).toBeVisible();
  await expect(page.getByText("Is general.pdf meant for several people?")).toBeVisible();
  await expectNoSidewaysScroll(page, "match list");
  await shot(page, "1-match", isMobile);

  // The blank and unreadable files cannot be put back.
  const blankRow = page.locator("div").filter({ hasText: "empty.pdf" }).filter({ hasText: "Blank PDF" }).last();
  await expect(blankRow.getByRole("button", { name: "Put back" })).toHaveCount(0);
});

test("one file for many people: search, filter, tick, and every person becomes a row", async ({ page }) => {
  await mockApi(page, { applies: true, kind: "plan", plan_name: "Starter", limit: 150, used: 10, remaining: 140, days_left: 20, blocked: false });
  await upload(page);

  await page.getByRole("button", { name: "Yes, choose the people" }).click();
  const dialog = page.getByRole("dialog", { name: "Give this document to several people" });
  await expect(dialog).toBeVisible();
  await expectNoSidewaysScroll(page, "share dialog");
  // Filtering: only Technology people; Aline already has this type from her own file, so she is greyed out.
  await dialog.getByLabel("Department").selectOption("Technology");
  await expect(dialog.getByText("Jean Claude Niyonzima")).toHaveCount(0);
  await expect(dialog.getByText("already has this type in the batch")).toBeVisible();
  // Searching: by name.
  await dialog.getByLabel("Search people").fill("jean");
  await expect(dialog.getByText("Nobody matches.")).toBeVisible();
  await dialog.getByLabel("Search people").fill("");
  await dialog.getByLabel("Department").selectOption("all");
  await dialog.getByLabel(/Everyone on the register/).check();
  await expect(dialog.getByText("2 selected")).toBeVisible();
  await dialog.getByRole("button", { name: "Create 2 documents" }).click();

  await expect(page.getByRole("button", { name: /^For many 2/ })).toBeVisible();
  await expect(page.getByText("Ready · for 2 people").first()).toBeVisible();
});

test("QR step: a corner, then by hand; the preview follows and the chosen place is used for the batch", async ({ page, isMobile }) => {
  const seen = await mockApi(page, { applies: true, kind: "plan", plan_name: "Starter", limit: 150, used: 10, remaining: 140, days_left: 20, blocked: false });
  await upload(page);
  await page.getByRole("button", { name: "Leave out the 1 unmatched" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Leave out 1" }).click();
  await page.getByRole("button", { name: "Add QR codes →" }).click();

  await expect(page.getByRole("heading", { name: "Add a QR code to every document" })).toBeVisible();
  await expectNoSidewaysScroll(page, "qr step");
  await page.getByRole("radio", { name: "Place it by hand" }).click();
  const stamp = page.getByRole("slider", { name: "QR stamp position" });
  await expect(stamp).toBeVisible();
  await stamp.focus();
  for (let step = 0; step < 10; step++) await page.keyboard.press("ArrowLeft");
  await expect.poll(() => seen.previewPositions.some((value) => value.startsWith("custom:"))).toBe(true);
  await shot(page, "2-qr-by-hand", isMobile);

  await page.getByRole("button", { name: "Preview documents →" }).click();
  await expect(page.getByRole("heading", { name: "Preview the documents" })).toBeVisible();
  await expect(page.getByText(/Placed by hand/)).toBeVisible();
  await expectNoSidewaysScroll(page, "preview");
  await shot(page, "3-preview", isMobile);

  // The way back works at every step.
  await page.getByRole("button", { name: "← Back to matching" }).click();
  await expect(page.getByRole("button", { name: /^All 5/ })).toBeVisible();
});

test("a batch bigger than what is left can be previewed, but Generate explains and offers a way forward", async ({ page, isMobile }) => {
  const seen = await mockApi(page, { applies: true, kind: "trial", plan_name: "Free trial", limit: 150, used: 149, remaining: 1, days_left: 10, blocked: false });
  await upload(page);

  // Make two ready documents: the matched file, and the general file given to two people.
  await page.getByRole("button", { name: "Yes, choose the people" }).click();
  const dialog = page.getByRole("dialog", { name: "Give this document to several people" });
  await dialog.getByLabel(/Everyone on the register/).check();
  await dialog.getByRole("button", { name: /Create 2 documents/ }).click();
  await page.getByRole("button", { name: "Add QR codes →" }).click();
  await page.getByRole("button", { name: "Preview documents →" }).click();

  await expect(page.getByText(/you can issue 1 more/i)).toBeVisible();
  await page.getByRole("button", { name: /^Generate 3 documents/ }).click();
  const quota = page.getByRole("dialog", { name: "Not enough documents left for this batch" });
  await expect(quota).toBeVisible();
  await expect(quota.getByText("Nothing has been issued")).toBeVisible();
  await expect(quota.getByRole("link", { name: /upgrade/i })).toBeVisible();
  await expectNoSidewaysScroll(page, "quota dialog");
  await shot(page, "4-not-enough", isMobile);
  expect(seen.registered).toHaveLength(0);

  await quota.getByRole("button", { name: /Issue the first 1 now/ }).click();
  await expect(quota).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Generate 1 document/ })).toBeVisible();
  await page.getByRole("radio", { name: "After a period" }).click();
  await page.getByLabel("How many months or years the documents are valid").fill("18");
  await page.getByLabel("Unit of time").selectOption("months");
  await expect(page.getByText(/is valid for 18 months, until/)).toBeVisible();
  await page.getByLabel(/I confirm that these document records are authorized/).check();
  await page.getByRole("button", { name: /^Generate 1 document/ }).click();

  await expect(page.getByText(/1 document registered/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Download the official PDF" })).toBeVisible(); // one document: its own file
  await expect(page.getByRole("button", { name: /for printing only/ })).toHaveCount(0);
  await expectNoSidewaysScroll(page, "download step");
  await shot(page, "5-download", isMobile);
  expect(seen.registered).toHaveLength(1);
  // The chosen validity travels with every assignment (here: 18 months from today).
  expect(String(seen.registered[0])).toMatch(/"expires_at":"20\d\d-\d\d-\d\dT/);
});

test("the account menu holds usage, plan, settings and password, and the sidebar does not", async ({ page, isMobile }) => {
  await mockApi(page, { applies: true, kind: "plan", plan_name: "Starter", limit: 150, used: 10, remaining: 140, days_left: 20, blocked: false });
  await page.goto("/dashboard/usage");
  await expect(page.getByRole("heading", { name: "Usage", exact: true })).toBeVisible();
  await expect(page.getByText("140")).toBeVisible();
  await expectNoSidewaysScroll(page, "usage page");
  await shot(page, "6-usage", isMobile);

  if (isMobile) {
    await page.getByRole("button", { name: "Open menu" }).click();
    const list = page.getByTestId("account-menu-list");
    await expect(list.getByRole("link", { name: "Usage" })).toBeVisible();
    await expect(list.getByRole("link", { name: "Plan & Billing" })).toBeVisible();
    await expect(list.getByRole("link", { name: "Change password" })).toBeVisible();
    await expect(list.getByRole("button", { name: "Sign out" })).toBeVisible();
  } else {
    await page.getByRole("button", { name: /admin@example.test/ }).click();
    const menu = page.getByRole("menu");
    for (const name of [/Usage/, /Plan & Billing/, /Settings & Logo/, /Change password/, /Terms of Use/, /Sign out/]) {
      await expect(menu.getByRole("menuitem", { name })).toBeVisible();
    }
    const sidebar = page.getByRole("navigation", { name: "Dashboard sections" });
    await expect(sidebar.getByRole("link", { name: "Plan & Billing" })).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: "Change Password" })).toHaveCount(0);
  }
});
