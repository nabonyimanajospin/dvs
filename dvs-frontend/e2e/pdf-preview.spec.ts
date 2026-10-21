import { expect, test } from "@playwright/test";

/**
 * A phone browser shows an empty box for a PDF inside a frame, so on touch screens the uploaded
 * document is drawn on a canvas instead. This uploads a real PDF and checks that something is painted.
 */

/** A valid one-page PDF with a black bar, so a blank canvas can be told apart from a drawn one. */
function makePdf(): Buffer {
  const content = "0 0 0 rg 20 20 260 60 re f BT /F1 24 Tf 30 130 Td (DDVS certificate) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((offset) => {
    body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

const PDF = makePdf();

test("the document being matched is drawn on a phone, not shown as an empty box", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Desktop uses the browser's own PDF viewer.");

  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: { success: true, data: { id: "u1", email: "admin@example.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false } },
      });
    }
    if (path.endsWith("/documents/allowance")) {
      return route.fulfill({ json: { success: true, data: { remaining: 100, limit: 100, used: 0 } } });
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
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/documents/bulk");
  await page.locator('input[type="file"]').setInputFiles([{ name: "aline.pdf", mimeType: "application/pdf", buffer: PDF }]);
  await page.getByRole("button", { name: "Review" }).first().click();

  const canvas = page.getByRole("img", { name: /aline\.pdf, page 1 of 1/ });
  await expect(canvas).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Page 1 of 1")).toBeVisible();

  // The black bar must really be on the canvas, otherwise the box is just as empty as before.
  await expect
    .poll(
      () =>
        canvas.evaluate((element) => {
          const target = element as HTMLCanvasElement;
          const pixels = target.getContext("2d")!.getImageData(0, 0, target.width, target.height).data;
          let dark = 0;
          for (let index = 0; index < pixels.length; index += 4) {
            if (pixels[index] < 60 && pixels[index + 1] < 60 && pixels[index + 2] < 60 && pixels[index + 3] > 200) dark += 1;
          }
          return dark;
        }),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(500);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
