import { expect, test, type Page } from "@playwright/test";

// The same address playwright.config.ts uses, so the sign-in cookie lands on whichever server the run targets.
const BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL || "http://localhost:3000";

const BASE_USER = { institution_id: "i1", terms_agreed: true, must_change_password: false };
const ADMIN = { ...BASE_USER, id: "u1", email: "admin@example.test", role: "institution_admin" };
const REGISTRAR = { ...BASE_USER, id: "u2", email: "registrar@example.test", role: "registrar" };

type Handler = (path: string, method: string, body: string | null) => unknown | undefined;

async function signIn(page: Page, user: Record<string, unknown>, handler: Handler) {
  await page.context().addCookies([{ name: "access_token", value: "test.access.token", url: BASE_URL }]);
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { success: true, data: user } });
    const answer = handler(path, request.method(), request.postData());
    if (answer !== undefined) return route.fulfill({ json: answer as object });
    return route.fulfill({ status: 503, json: { success: false } });
  });
}

const DOC = {
  id: "d1",
  public_document_id: "KLI-CRT-2026-0001",
  holder_name: "Aline Mukamana",
  document_type: "CRT",
  department: "Technology",
  issue_year: 2026,
  grade_class: null,
  status: "active",
  created_at: "2026-10-01T09:00:00",
  stamped_pdf_key: "k",
};

const page_of = (items: unknown[]) => ({ success: true, data: { total: items.length, limit: 50, offset: 0, items } });

const REQUEST = {
  public_document_id: "KLI-CRT-2026-0001",
  holder_name: "Aline Mukamana",
  document_type: "CRT",
  department: "Technology",
  issue_year: 2026,
  status: "active",
  reason: "Issued to the wrong person",
  requested_at: "2026-10-18T10:30:00",
  requested_by_email: "registrar@example.test",
};

test("a registrar asks for a revocation in one step and the document is not revoked", async ({ page, isMobile }) => {
  const sent: string[] = [];
  await signIn(page, REGISTRAR, (path, method, body) => {
    if (path.endsWith("/revoke") && method === "POST") {
      sent.push(body ?? "");
      return { success: true, data: { status: "revoke_requested", public_document_id: DOC.public_document_id } };
    }
    if (path.endsWith("/documents")) return page_of([DOC]);
    return undefined;
  });
  await page.goto("/dashboard/documents");
  await expect(page.getByRole("button", { name: "Revoke", exact: true })).toHaveCount(0); // not an instant action for a registrar
  if (isMobile) {
    await page.getByRole("button", { name: `More actions for ${DOC.holder_name}` }).click();
    await expect(page.getByRole("menuitem", { name: "Revoke", exact: true })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Request revocation" }).click();
  } else {
    await page.getByRole("button", { name: "Request revocation" }).first().click();
  }

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/stays valid and verifiable/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Send request" })).toBeDisabled(); // a reason is required
  await dialog.getByPlaceholder("Why should this be revoked?").fill("Issued to the wrong person");
  await dialog.getByRole("button", { name: "Send request" }).click();

  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toContain("Issued to the wrong person");
  await expect(page.getByText(/Request sent\. The document stays valid/)).toBeVisible();
});

test("a document with an open request is marked and cannot be requested twice", async ({ page }) => {
  await signIn(page, REGISTRAR, (path) => (path.endsWith("/documents") ? page_of([{ ...DOC, revoke_requested: true }]) : undefined));
  await page.goto("/dashboard/documents");
  await expect(page.getByText("Revocation requested")).toBeVisible();
  await expect(page.getByRole("button", { name: "Request revocation" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Request revocation" })).toHaveCount(0);
});

test("an admin sees the waiting requests and approving one sends the decision", async ({ page }) => {
  const decisions: string[] = [];
  await signIn(page, ADMIN, (path, method, body) => {
    if (path.endsWith("/revoke-decision") && method === "POST") {
      decisions.push(body ?? "");
      return { success: true, data: { status: "revoked", public_document_id: REQUEST.public_document_id } };
    }
    if (path.endsWith("/documents/revoke-requests")) {
      return { success: true, data: decisions.length ? { total: 0, items: [] } : { total: 1, items: [REQUEST] } };
    }
    if (path.endsWith("/documents")) return page_of([]);
    return undefined;
  });
  await page.goto("/dashboard/documents/pending");
  const panel = page.getByRole("region", { name: /Revocation requests/ });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Issued to the wrong person")).toBeVisible();

  await panel.getByRole("button", { name: "Approve revocation" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/cannot be undone/)).toBeVisible();
  expect(decisions).toHaveLength(0); // nothing is sent until the second, deliberate click
  await dialog.getByRole("button", { name: "Yes, revoke it" }).click();

  await expect.poll(() => decisions.length).toBe(1);
  expect(JSON.parse(decisions[0]).decision).toBe("approve");
  await expect(panel).toBeHidden(); // the queue is empty again
});

test("declining a request leaves the document alone and says so", async ({ page }) => {
  const decisions: string[] = [];
  await signIn(page, ADMIN, (path, method, body) => {
    if (path.endsWith("/revoke-decision") && method === "POST") {
      decisions.push(body ?? "");
      return { success: true, data: { status: "active", public_document_id: REQUEST.public_document_id } };
    }
    if (path.endsWith("/documents/revoke-requests")) return { success: true, data: { total: 1, items: [REQUEST] } };
    if (path.endsWith("/documents")) return page_of([]);
    return undefined;
  });
  await page.goto("/dashboard/documents/pending");
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  await page.getByRole("dialog").getByLabel(/Note for the registrar/).fill("The record is correct");
  await page.getByRole("button", { name: "Decline request" }).click();
  await expect.poll(() => decisions.length).toBe(1);
  expect(JSON.parse(decisions[0])).toMatchObject({ decision: "decline", note: "The record is correct" });
  await expect(page.getByText(/Request declined\. The document stays valid/)).toBeVisible();
});

test("with nothing waiting, the pending page shows no revocation panel", async ({ page }) => {
  await signIn(page, ADMIN, (path) => {
    if (path.endsWith("/documents/revoke-requests")) return { success: true, data: { total: 0, items: [] } };
    if (path.endsWith("/documents")) return page_of([]);
    return undefined;
  });
  await page.goto("/dashboard/documents/pending");
  await expect(page.getByText("No pending documents")).toBeVisible();
  await expect(page.getByRole("region", { name: /Revocation requests/ })).toHaveCount(0);
});

// ── Phone layout ─────────────────────────────────────────────────────────────────────────────────

const AUDIT = { id: 1, action: "document.revoke", target_type: "document", target_id: "KLI-CRT-2026-0001", actor_role: "institution_admin", created_at: "2026-10-18T10:30:00" };
const CHECK = { document_id: "KLI-CRT-2026-0001", outcome: "VERIFIED", ip: "203.0.113.7", checked_at: "2026-10-18T10:30:00" };
const TEAM = {
  users: [{ id: "u9", email: "a.very.long.registrar.address@example-institution.ac.rw", role: "registrar", is_active: true, is_primary_admin: false, created_at: "2026-09-01T00:00:00" }],
  delegations: [],
  actor_is_primary_admin: true,
};

function staffApi(path: string): unknown | undefined {
  if (path.endsWith("/documents/revoke-requests")) return { success: true, data: { total: 1, items: [REQUEST] } };
  if (path.endsWith("/documents/audit-logs")) return { success: true, data: { total: 1, limit: 50, offset: 0, items: [AUDIT] } };
  if (path.endsWith("/documents/verifications")) {
    return { success: true, data: { total: 1, limit: 50, offset: 0, items: [CHECK], summary: { total: 1, verified: 1, not_found: 0, revoked: 0, tampered: 0, disputed: 0, expired: 0, other: 0 } } };
  }
  if (path.endsWith("/institutions/users")) return { success: true, data: TEAM };
  if (path.endsWith("/documents")) return page_of([{ ...DOC, status: "pending_approval", has_source_file: true }, { ...DOC, id: "d2", public_document_id: "KLI-CRT-2026-0002", revoke_requested: true }]);
  return undefined;
}

test.describe("phone width (375px)", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const route of [
    "/dashboard/documents/pending",
    "/dashboard/verifications",
    "/dashboard/audit-logs",
    "/dashboard/users",
  ]) {
    test(`${route} fits the screen and every cell carries its column name`, async ({ page }) => {
      await signIn(page, ADMIN, (path) => staffApi(path));
      await page.goto(route);
      await expect(page.locator("table.table-stack").first()).toBeVisible();

      // No sideways scrolling: the page is never wider than the screen.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      // The column header row is hidden, so each cell must announce its own column.
      const labelled = await page.evaluate(() => {
        const cells = Array.from(document.querySelectorAll("table.table-stack tbody td"));
        const named = cells.filter((cell) => cell.hasAttribute("data-label"));
        return { cells: cells.length, named: named.length, firstLabel: getComputedStyle(named[0], "::before").content };
      });
      expect(labelled.cells).toBeGreaterThan(0);
      expect(labelled.named).toBe(labelled.cells);
      expect(labelled.firstLabel).not.toBe("none");
    });
  }

  test("documents are one line each, like a chat list, and fit the screen", async ({ page }) => {
    await signIn(page, ADMIN, (path) => staffApi(path));
    await page.goto("/dashboard/documents");
    const list = page.getByRole("list", { name: "Documents" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(page.locator("table")).toHaveCount(0);
    const first = list.getByRole("listitem").first();
    await expect(first.getByText("AM", { exact: true })).toBeVisible(); // initials avatar
    await expect(first.getByText(DOC.public_document_id)).toBeVisible();
    await expect(first.getByRole("button", { name: "Approve" })).toBeVisible(); // a decision waiting is a button on the row
    await expect(list.getByText("Revocation requested")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test("approvals are one line each, can be chosen together, and fit the screen", async ({ page }) => {
    await signIn(page, ADMIN, (path) => staffApi(path));
    await page.goto("/dashboard/documents/pending");
    const list = page.getByRole("list", { name: "Waiting for approval" });
    await expect(list.getByRole("listitem").first()).toBeVisible();
    await expect(list.getByRole("button", { name: "Approve", exact: true }).first()).toBeVisible();
    await list.getByRole("checkbox").first().check();
    await expect(page.getByRole("button", { name: "Approve selected (1)" })).toBeEnabled();
    await expect(page.getByRole("searchbox")).toHaveCount(1); // only the list's own search
    await expect(page.getByRole("link", { name: "Back to Dashboard" })).toBeHidden(); // the tab bar does that job
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test("search is available on a phone, and a list shows only its own search", async ({ page }) => {
    await signIn(page, ADMIN, (path) => staffApi(path));
    await page.goto("/dashboard");
    await expect(page.getByRole("searchbox", { name: /Search students or credentials/ })).toBeVisible();

    const listRequests: string[] = [];
    page.on("request", (request) => { if (/\/documents\?/.test(request.url())) listRequests.push(request.url()); });
    await page.goto("/dashboard/documents");
    const search = page.getByRole("searchbox", { name: "Search name or ID" });
    await expect(search).toBeVisible();
    await expect(page.getByRole("searchbox", { name: /Search students or credentials/ })).toHaveCount(0);
    await search.fill("Aline");
    await expect.poll(() => listRequests.some((url) => url.includes("search=Aline"))).toBe(true);
    await page.getByRole("button", { name: "Pending", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pending", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => listRequests.some((url) => url.includes("status=pending_approval"))).toBe(true);
  });

  test("a verified result is one clear card that fits the screen", async ({ page }) => {
    await page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.includes("/verification/")) {
        return route.fulfill({
          json: {
            success: true,
            data: {
              status: "VERIFIED",
              public_document_id: "KLI-CRT-2026-0001",
              holder_name: "Aline Mukamana",
              document_type: "CRT",
              department: "Technology",
              issue_year: 2026,
              institution_name: "Kigali Learning Institute",
              institution_code: "KLI",
              created_at: "2026-10-01T09:00:00",
              signature_verified: true,
              has_pdf: true,
              evidence_type: "completion",
              details_locked: false,
            },
          },
        });
      }
      return route.fulfill({ status: 503, json: { success: false } });
    });
    await page.goto("/verify/KLI-CRT-2026-0001");
    const card = page.getByRole("article");
    await expect(card.getByRole("heading", { name: "This record is genuine." })).toBeVisible();
    await expect(card.getByText("How we know")).toBeVisible();
    await expect(card.getByText(/official PDF stored with this record is unchanged/)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
