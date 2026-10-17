import { expect, test } from "@playwright/test";

const SUMMARY = {
  period: { from: "2026-09-18", to: "2026-10-17" },
  issued: {
    total: 12, by_type: { CRT: 8, DEG: 4 }, by_department: { Technology: 9, Business: 3 },
    by_status: { active: 10, revoked: 2, pending_approval: 3 }, waiting_approval: 3, by_day: [{ day: "2026-10-01", count: 12 }],
  },
  verifications: {
    total: 20, by_outcome: { VERIFIED: 15, TAMPERED: 3, REVOKED: 2 }, by_day: [{ day: "2026-10-02", count: 20 }],
    warnings: { TAMPERED: 3, REVOKED: 2, KEY_REVOKED: 0, ISSUER_SUSPENDED: 0 },
  },
};

test("reports: summary, issuance, verification and audit each show real tables, and the spreadsheet follows the period", async ({ page }) => {
  const downloads: string[] = [];
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({ json: { success: true, data: { id: "u1", email: "admin@example.test", role: "institution_admin", institution_id: "i1", terms_agreed: true, must_change_password: false } } });
    }
    if (path.endsWith("/documents/reports/summary")) return route.fulfill({ json: { success: true, data: SUMMARY } });
    if (path.endsWith("/documents/export") || path.endsWith("/documents/verifications/export") || path.endsWith("/documents/audit-logs/export")) {
      downloads.push(`${path.split("/documents")[1]}?${url.searchParams.toString()}`);
      return route.fulfill({ status: 200, contentType: "text/csv", body: "a,b\n1,2\n" });
    }
    if (path.endsWith("/documents/verifications")) {
      return route.fulfill({ json: { success: true, data: { total: 1, limit: 25, offset: 0, summary: {}, items: [{ document_id: "KLI-CRT-2026-0001", outcome: "TAMPERED", ip: null, checked_at: new Date().toISOString() }] } } });
    }
    if (path.endsWith("/documents/audit-logs")) {
      return route.fulfill({ json: { success: true, data: { total: 1, limit: 25, offset: 0, items: [{ id: 1, actor_role: "institution_admin", action: "document.create", target_type: "document", target_id: "KLI-CRT-2026-0001", metadata_json: null, created_at: new Date().toISOString(), chain_hash: null }] } } });
    }
    if (path.endsWith("/documents")) {
      return route.fulfill({
        json: { success: true, data: { total: 1, limit: 25, offset: 0, items: [{ id: "d1", public_document_id: "KLI-CRT-2026-0001", holder_name: "Aline Mukamana", document_type: "CRT", department: "Technology", issue_year: 2026, grade_class: null, status: "active", created_at: new Date().toISOString(), stamped_pdf_key: "k" }] } },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/dashboard/reports");
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
  // Summary: the new cards and breakdowns, with shares.
  await expect(page.getByText("+ 3 waiting for approval")).toBeVisible();
  await expect(page.getByText("75% came back valid")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Issued, by department" })).toBeVisible();
  await expect(page.getByText("Technology").first()).toBeVisible();

  await page.getByRole("tab", { name: /Issuance/ }).click();
  await expect(page.getByRole("link", { name: "KLI-CRT-2026-0001" })).toBeVisible();
  await expect(page.getByText("Aline Mukamana")).toBeVisible();

  await page.getByRole("tab", { name: /Verification/ }).click();
  await expect(page.getByText("Tampered").first()).toBeVisible();

  await page.getByRole("tab", { name: /Audit/ }).click();
  await expect(page.getByText("document · create")).toBeVisible();

  // The spreadsheet is the whole period of the tab that is open.
  await page.getByRole("button", { name: "Download as spreadsheet" }).click();
  await expect.poll(() => downloads.length).toBe(1);
  expect(downloads[0]).toMatch(/^\/audit-logs\/export\?date_from=\d{4}-\d{2}-\d{2}&date_to=\d{4}-\d{2}-\d{2}$/);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
