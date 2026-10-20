import { expect, test, type Page } from "@playwright/test";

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

const doc = (over: Record<string, unknown>) => ({
  id: "d1", public_document_id: "KLI-CRT-2026-0001", holder_name: "Aline Mukamana", document_type: "CRT",
  department: "Technology", issue_year: 2026, grade_class: null, status: "pending_approval",
  created_at: "2026-10-01T09:00:00", stamped_pdf_key: null, has_source_file: true, ...over,
});
const page_of = (items: unknown[]) => ({ success: true, data: { total: items.length, limit: 50, offset: 0, items } });

test("an admin rejects a pending submission with a reason", async ({ page }) => {
  const sent: string[] = [];
  await signIn(page, ADMIN, (path, method, body) => {
    if (path.endsWith("/reject") && method === "POST") {
      sent.push(body ?? "");
      return { success: true, data: { status: "rejected", public_document_id: "KLI-CRT-2026-0001" } };
    }
    if (path.endsWith("/documents/revoke-requests")) return { success: true, data: { total: 0, items: [] } };
    if (path.endsWith("/documents")) return page_of(sent.length ? [] : [doc({})]);
    return undefined;
  });
  await page.goto("/dashboard/documents/pending");
  await page.getByRole("button", { name: "Reject", exact: true }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Reject submission" })).toBeDisabled(); // a reason is required
  await dialog.getByLabel("Reason").fill("Wrong spelling of the name");
  await dialog.getByRole("button", { name: "Reject submission" }).click();

  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toContain("Wrong spelling of the name");
  await expect(page.getByText(/Submission rejected/)).toBeVisible();
  await expect(page.getByText("No pending documents")).toBeVisible();
});

test("a registrar can withdraw only their own submission, from the documents list", async ({ page }) => {
  const sent: string[] = [];
  await signIn(page, REGISTRAR, (path, method, body) => {
    if (path.endsWith("/reject") && method === "POST") {
      sent.push(body ?? "");
      return { success: true, data: { status: "withdrawn", public_document_id: "KLI-CRT-2026-0001" } };
    }
    if (path.endsWith("/documents")) {
      return page_of([
        doc({ id: "d1", public_document_id: "KLI-CRT-2026-0001", created_by_me: true }),
        doc({ id: "d2", public_document_id: "KLI-CRT-2026-0002", holder_name: "Someone Else", created_by_me: false }),
      ]);
    }
    return undefined;
  });
  await page.goto("/dashboard/documents");
  await expect(page.getByRole("button", { name: "Withdraw" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Reject", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);

  await page.getByRole("button", { name: "Withdraw" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("Typed it twice");
  await dialog.getByRole("button", { name: "Withdraw submission" }).click();
  await expect.poll(() => sent.length).toBe(1);
  await expect(page.getByText("Submission withdrawn.")).toBeVisible();
});

test("an admin decides a holder's dispute from the documents list", async ({ page }) => {
  const sent: string[] = [];
  await signIn(page, ADMIN, (path, method, body) => {
    if (path.endsWith("/dispute-decision") && method === "POST") {
      sent.push(body ?? "");
      return { success: true, data: { status: "revoked", public_document_id: "KLI-CRT-2026-0001" } };
    }
    if (path.endsWith("/documents")) return page_of([doc({ status: "disputed", stamped_pdf_key: "k" })]);
    return undefined;
  });
  await page.goto("/dashboard/documents");
  await page.getByRole("button", { name: "Decide dispute" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Note for the holder/).fill("Evidence stands");
  await dialog.getByRole("button", { name: "Uphold revocation" }).click();

  await expect.poll(() => sent.length).toBe(1);
  expect(JSON.parse(sent[0])).toMatchObject({ decision: "uphold", note: "Evidence stands" });
  await expect(page.getByText(/Revocation upheld/)).toBeVisible();
});

test("a registrar does not see the dispute decision", async ({ page }) => {
  await signIn(page, REGISTRAR, (path) => (path.endsWith("/documents") ? page_of([doc({ status: "disputed", stamped_pdf_key: "k" })]) : undefined));
  await page.goto("/dashboard/documents");
  await expect(page.getByText("KLI-CRT-2026-0001")).toBeVisible();
  await expect(page.getByRole("button", { name: "Decide dispute" })).toHaveCount(0);
});

test("staff creation says plainly when the email could not be sent", async ({ page }) => {
  await signIn(page, ADMIN, (path, method) => {
    if (path.endsWith("/institutions/users") && method === "POST") {
      return {
        success: true,
        data: { status: "created", email: "new@example.com", role: "registrar", email_sent: false,
          message: "The account was created but the email could not be sent. Use Reset password to send a new one." },
      };
    }
    if (path.endsWith("/institutions/users")) return { success: true, data: { users: [], delegations: [], actor_is_primary_admin: true } };
    return undefined;
  });
  await page.goto("/dashboard/users");
  await page.getByPlaceholder("user@institution.rw").fill("new@example.com");
  await page.getByRole("button", { name: "Create user" }).click();
  await expect(page.getByText(/email could not be sent/)).toBeVisible();
});
