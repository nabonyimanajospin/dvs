import { expect, test } from "@playwright/test";

const REPORT = {
  period: { from: "2026-10-10", to: "2026-11-08" },
  issued: {
    total: 3, by_type: { DIP: 2, DEG: 1 }, by_department: { Science: 3 }, by_status: { active: 3 }, waiting_approval: 1,
    by_day: [{ day: "2026-11-06", count: 3 }],
  },
  verifications: {
    total: 4, by_outcome: { VERIFIED: 3, TAMPERED: 1 }, by_day: [{ day: "2026-11-07", count: 4 }],
    warnings: { TAMPERED: 1, REVOKED: 0, KEY_REVOKED: 0, ISSUER_SUSPENDED: 0 },
  },
  institutions: {
    total: 3, new_applications: 1, by_status: { approved: 2, pending: 1 },
    activity: [
      { name: "First Polytechnic", code: "FPOLY", status: "approved", issued: 2, checks: 3, warnings: 1 },
      { name: "Second University", code: "SUNI", status: "approved", issued: 1, checks: 1, warnings: 0 },
    ],
  },
};

test("the platform report shows every institution's figures and downloads the chosen file", async ({ page, context }) => {
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  const downloads: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) {
      return route.fulfill({ json: { success: true, data: {
        id: "test-admin", email: "admin@example.test", role: "super_admin", institution_id: null, terms_agreed: true, must_change_password: false,
      } } });
    }
    if (url.pathname.endsWith("/admin/reports/summary/export")) {
      downloads.push(url.searchParams.get("format") ?? "");
      return route.fulfill({ body: "%PDF-1.4 test", headers: { "content-type": "application/pdf" } });
    }
    if (url.pathname.endsWith("/admin/reports/summary")) return route.fulfill({ json: { success: true, data: REPORT } });
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/admin?tab=reports");
  await expect(page.getByRole("heading", { name: "Platform report" })).toBeVisible();
  await expect(page.getByText("Approved institutions", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("Checks that raised a warning")).toBeVisible();
  await expect(page.getByRole("heading", { name: "How the checks came out" })).toBeVisible();
  await expect(page.getByText("Diploma")).toBeVisible(); // readable type names, not "DIP"

  const table = page.getByRole("table");
  await expect(table.getByText("First Polytechnic")).toBeVisible();
  await page.getByPlaceholder("Name or code").fill("suni");
  await expect(table.getByText("Second University")).toBeVisible();
  await expect(table.getByText("First Polytechnic")).toHaveCount(0);

  // One "Download" button; the formats are in its menu.
  await page.getByRole("button", { name: "Download" }).click();
  const menu = page.getByRole("menu", { name: "Download" });
  await expect(menu.getByRole("menuitem")).toHaveText([/^PDF/, /^Excel/, /^CSV/, /^Print this page/]);
  await menu.getByRole("menuitem", { name: /PDF/ }).click();
  await expect.poll(() => downloads).toEqual(["pdf"]);
  await expect(menu).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("printing a report prints the report, not a blank page, and leaves the menus out", async ({ page, context }) => {
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) {
      return route.fulfill({ json: { success: true, data: {
        id: "test-admin", email: "admin@example.test", role: "super_admin", institution_id: null, terms_agreed: true, must_change_password: false,
      } } });
    }
    if (url.pathname.endsWith("/admin/reports/summary")) return route.fulfill({ json: { success: true, data: REPORT } });
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/admin?tab=reports");
  await expect(page.getByRole("heading", { name: "Platform report" })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { name: "Platform report" })).toBeVisible();
  await expect(page.getByRole("table").getByText("First Polytechnic")).toBeVisible();
  await expect(page.getByRole("banner")).toBeHidden();
});

test("print proof on a verification result still prints only the result card", async ({ page }) => {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/verification/KLI-CRT-2026-0001")) {
      return route.fulfill({ json: { success: true, data: {
        status: "VERIFIED", public_document_id: "KLI-CRT-2026-0001", institution_name: "Kigali Learning Institute", details_locked: true,
      } } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });
  await page.goto("/verify/KLI-CRT-2026-0001");
  await expect(page.locator("#verification-result-card")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#verification-result-card")).toBeVisible();
  await expect(page.getByRole("link", { name: "Verify another document" })).toBeHidden();
});

test("one institution's report can be opened from the list or the picker, and downloaded on its own", async ({ page, context }) => {
  const asked: string[] = [];
  const exported: string[] = [];
  await context.addCookies([{ name: "access_token", value: "test.access.token", url: "http://localhost:3000" }]);
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) {
      return route.fulfill({ json: { success: true, data: {
        id: "test-admin", email: "admin@example.test", role: "super_admin", institution_id: null, terms_agreed: true, must_change_password: false,
      } } });
    }
    if (url.pathname.endsWith("/admin/reports/summary/export")) {
      exported.push(url.search);
      return route.fulfill({ status: 200, contentType: "application/pdf", body: "%PDF" });
    }
    if (url.pathname.endsWith("/admin/reports/summary")) {
      const code = url.searchParams.get("institution");
      asked.push(code ?? "all");
      if (!code) return route.fulfill({ json: { success: true, data: REPORT } });
      const { institutions: _all, ...figures } = REPORT;
      return route.fulfill({ json: { success: true, data: {
        ...figures,
        issued: { ...REPORT.issued, total: 2, by_department: { Science: 2 } },
        institution: { name: "First Polytechnic", code, status: "approved" },
      } } });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/admin?tab=reports");
  await expect(page.getByRole("heading", { name: "Platform report" })).toBeVisible();
  // The name opens the report (on wide screens there is also a "Report" button at the end of the row).
  await page.getByRole("table").getByRole("button", { name: "First Polytechnic", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Report: First Polytechnic" })).toBeVisible();
  await expect(page.getByText("Issued, by department")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Activity by institution" })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Institution", exact: true })).toHaveValue("FPOLY");
  expect(asked).toContain("FPOLY");

  await page.getByRole("button", { name: "Download" }).click();
  await page.getByRole("menuitem", { name: /PDF/ }).click();
  await expect.poll(() => exported.length).toBe(1);
  expect(exported[0]).toContain("institution=FPOLY");

  await page.getByRole("button", { name: "Back to all institutions" }).click();
  await expect(page.getByRole("heading", { name: "Platform report" })).toBeVisible();
  await page.getByRole("combobox", { name: "Institution", exact: true }).selectOption("SUNI");
  await expect.poll(() => asked.at(-1)).toBe("SUNI");
});
