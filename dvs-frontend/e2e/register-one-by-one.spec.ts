import { expect, test } from "@playwright/test";

/**
 * "Register One by One" with a brand-new student. The wizard once sent the server a student without a level or
 * program (and with the email optional), so it always failed with "Validation failed". It now asks for what the
 * server needs, says in plain words what is missing, leaves the number to the system, and creates the student only
 * once even when the document step has to be tried again.
 */

const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://localhost:3000";

test("a new student is created once with everything the server needs, and the document follows", async ({ page }) => {
  const studentBodies: Array<Record<string, unknown>> = [];
  let documentPosts = 0;

  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: { success: true, data: { id: "u1", email: "admin@auca.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false } },
      });
    }
    if (path.endsWith("/students") && request.method() === "POST") {
      const body = request.postDataJSON() as Record<string, unknown>;
      studentBodies.push(body);
      return route.fulfill({
        json: { success: true, data: { id: "s-new", full_name: body.full_name, email: body.email, student_number: "AUCA-00007", program: body.program, department: null } },
      });
    }
    if (path.endsWith("/students")) {
      return route.fulfill({ json: { success: true, data: { items: [], total: 0, limit: 20, offset: 0 } } });
    }
    if (path.endsWith("/documents") && request.method() === "POST") {
      documentPosts += 1;
      if (documentPosts === 1) {
        // The first try fails (for example the connection drops); the student must not be created again.
        return route.fulfill({ status: 503, json: { success: false, error: { message: "DDVS is temporarily unavailable." } } });
      }
      return route.fulfill({
        json: { success: true, data: { public_document_id: "AUCA-DEG-2026-0000NEW", status: "pending_approval", has_source_file: false, qr_public_url: "", stamped_pdf_url: null } },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/documents/new");
  await page.getByRole("button", { name: "Create and link" }).click();

  // Nothing filled in: one plain sentence naming everything that is missing.
  await page.getByRole("button", { name: /Next: Document Details/ }).click();
  await expect(page.getByText(/Please fill in the full name, the program or course, the level/).first()).toBeVisible();

  await page.getByLabel("Full Name *").fill("Eric Niyonzima");
  await page.getByLabel("Program / Course *").fill("BSc Software Engineering");
  await page.getByLabel("Level *").selectOption("Undergraduate");
  await page.getByLabel("Email *").fill("eric.n@gmail.com");
  // The student number is left empty: the system numbers the student.
  await page.getByRole("button", { name: /Next: Document Details/ }).click();

  await expect(page.getByLabel("Department or Program *")).toHaveValue("BSc Software Engineering");
  await page.locator("select").filter({ has: page.locator('option[value="DEG"]') }).selectOption("DEG");
  await page.getByRole("button", { name: /Next: Upload PDF/ }).click();

  const submit = page.getByRole("button", { name: /Create Pending Record/ });
  await submit.click();
  await expect(page.getByText("DDVS is temporarily unavailable.").first()).toBeVisible();
  await submit.click(); // try again
  await expect(page.getByText("AUCA-DEG-2026-0000NEW").first()).toBeVisible();

  expect(studentBodies).toHaveLength(1); // created once, reused on the second try
  expect(studentBodies[0]).toMatchObject({
    full_name: "Eric Niyonzima",
    program: "BSc Software Engineering",
    level: "Undergraduate",
    email: "eric.n@gmail.com",
  });
  expect(studentBodies[0].student_number).toBeUndefined();
  expect(documentPosts).toBe(2);
});
