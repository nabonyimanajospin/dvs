import { expect, test } from "@playwright/test";

test("the tamper check runs page by page, shows progress, and names what needs attention", async ({ page }) => {
  const asked: number[] = [];
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: { success: true, data: { id: "u1", email: "admin@example.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false } },
      });
    }
    if (path.endsWith("/documents/integrity-check")) {
      const { offset } = JSON.parse(request.postData() ?? "{}");
      asked.push(offset);
      const first = offset === 0;
      return route.fulfill({
        json: {
          success: true,
          data: {
            total: 150, offset, next_offset: first ? 100 : null, checked: first ? 100 : 50, fine: first ? 99 : 50,
            tampered: first ? 1 : 0, blank: 0, unreadable: 0, checked_at: new Date().toISOString(),
            findings: first
              ? [{ public_document_id: "KLI-CRT-2026-0042", holder_name: "Aline Mukamana", document_type: "CRT", issue_year: 2026, status: "active", kind: "tampered", reason: "The PDF file does not match its registered hash." }]
              : [],
          },
        },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/integrity");
  await expect(page.getByRole("heading", { name: "Tamper check" })).toBeVisible();
  await page.getByRole("button", { name: "Run the check" }).click();

  await expect(page.getByText("150 of 150")).toBeVisible();
  expect(asked).toEqual([0, 100]);
  const findings = page.getByRole("region", { name: "Findings" });
  await expect(findings.getByText("Aline Mukamana")).toBeVisible();
  await expect(findings.getByText("Signature does not match")).toBeVisible();
  await expect(findings.getByRole("link", { name: /review or revoke/ })).toHaveAttribute("href", /documents\/view\?id=KLI-CRT-2026-0042/);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
