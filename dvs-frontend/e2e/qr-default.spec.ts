import { expect, test } from "@playwright/test";

/**
 * The QR stamp starts in the corner the institution chose in Settings. A corner picked earlier in the same
 * browser (for example on a phone) must not silently override it.
 */

const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://localhost:3000";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

async function setUp(page: import("@playwright/test").Page, institutionDefault: string) {
  const previewPositions: string[] = [];
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: { success: true, data: { id: "u1", email: "admin@example.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false } },
      });
    }
    if (path.endsWith("/institutions/settings")) {
      return route.fulfill({ json: { success: true, data: { default_qr_position: institutionDefault, holder_label: "Student" } } });
    }
    if (path.endsWith("/documents/allowance")) {
      return route.fulfill({ json: { success: true, data: { applies: true, kind: "plan", plan_name: "Starter", limit: 150, used: 0, remaining: 150, days_left: 20, blocked: false } } });
    }
    if (path.endsWith("/documents/bulk/match")) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            proposals: [{
              filename: "aline.pdf", sha256: "aline", extracted_name: "Aline Mukamana", extracted_student_number: null,
              document_type: "CRT", document_type_label: "Certificate", decision: "matched", confidence: 1,
              student_number: "S-001", student_name: "Aline Mukamana", student_email: "aline@example.com",
              reason: "Matched by name.", alternatives: [],
            }],
            students: [{ student_number: "S-001", full_name: "Aline Mukamana", email: "aline@example.com", department: "Technology" }],
          },
        },
      });
    }
    if (path.endsWith("/documents/bulk/stamp-preview")) {
      previewPositions.push(request.postData()?.match(/name="position"\r\n\r\n([^\r]+)/)?.[1] ?? "");
      return route.fulfill({ status: 200, contentType: "application/pdf", body: PDF });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });
  return previewPositions;
}

async function toQrStep(page: import("@playwright/test").Page) {
  await page.goto("/dashboard/documents/bulk");
  await page.locator('input[type="file"]').setInputFiles([{ name: "aline.pdf", mimeType: "application/pdf", buffer: PDF }]);
  await page.getByRole("button", { name: "Add QR codes →" }).click();
  await expect(page.getByRole("heading", { name: "Add a QR code to every document" })).toBeVisible();
}

test("the QR step starts in the institution's own default corner", async ({ page }) => {
  const positions = await setUp(page, "top_left");
  await toQrStep(page);
  await expect.poll(() => positions.at(-1)).toBe("top_left");
});

test("a corner remembered from earlier in this browser does not override the institution default", async ({ page }) => {
  const positions = await setUp(page, "bottom_right");
  await page.addInitScript(() => window.localStorage.setItem("ddvs.qrPosition", "bottom_left"));
  await toQrStep(page);
  await expect.poll(() => positions.at(-1)).toBe("bottom_right");
  expect(positions).not.toContain("bottom_left");
});
