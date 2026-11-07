import { expect, test } from "@playwright/test";

const RECORD = {
  status: "VERIFIED",
  public_document_id: "KLI-CRT-2026-0001",
  institution_name: "Kigali Learning Institute",
  holder_name: "A**** M*******",
  document_type: "CRT",
  department: "Technology",
  issue_year: 2026,
  reason: "Signature valid, record active.",
};

test("a verified result lets the person with a paper check the name, and a wrong name is a clear no", async ({ page }) => {
  const asked: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/confirm-holder")) {
      const name = String(JSON.parse(request.postData() ?? "{}").name ?? "");
      asked.push(name);
      return route.fulfill({ json: { success: true, data: { matches: /aline/i.test(name) && /mukamana/i.test(name) } } });
    }
    if (path.endsWith("/verification/KLI-CRT-2026-0001")) return route.fulfill({ json: { success: true, data: RECORD } });
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/verify/KLI-CRT-2026-0001");
  const card = page.getByRole("region", { name: "Check the paper" });
  await expect(card).toBeVisible();

  await card.getByLabel("Name printed on the paper").fill("Someone Else");
  await card.getByRole("button", { name: "Check the paper" }).click();
  await expect(card.getByRole("alert").filter({ hasText: "does not match this record" })).toBeVisible();

  await card.getByLabel("Name printed on the paper").fill("Mukamana Aline");
  await card.getByRole("button", { name: "Check the paper" }).click();
  await expect(card.getByRole("status").filter({ hasText: "matches this official record" })).toBeVisible();
  expect(asked).toEqual(["Someone Else", "Mukamana Aline"]);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("the grade printed on a paper is checked once the name matches, and a changed grade is a clear no", async ({ page }) => {
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/confirm-holder")) {
      const body = JSON.parse(route.request().postData() ?? "{}");
      const matches = /aline/i.test(body.name ?? "") && /mukamana/i.test(body.name ?? "");
      const data: Record<string, unknown> = { matches };
      if (body.grade) data.grade_matches = matches ? /^second class upper$/i.test(body.grade) : null;
      return route.fulfill({ json: { success: true, data } });
    }
    if (path.endsWith("/verification/KLI-CRT-2026-0001")) return route.fulfill({ json: { success: true, data: RECORD } });
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/verify/KLI-CRT-2026-0001");
  await expect(page.getByRole("heading", { name: "This record is genuine." })).toBeVisible();
  const card = page.getByRole("region", { name: "Check the paper" });

  await card.getByLabel("Name printed on the paper").fill("Aline Mukamana");
  await card.getByLabel("Grade printed on the paper (optional)").fill("First Class");
  await card.getByRole("button", { name: "Check the paper" }).click();
  await expect(card.getByRole("alert").filter({ hasText: "The grade does not match this record" })).toBeVisible();

  await card.getByLabel("Grade printed on the paper (optional)").fill("Second Class Upper");
  await card.getByRole("button", { name: "Check the paper" }).click();
  await expect(card.getByRole("status").filter({ hasText: "The grade on your paper matches this record" })).toBeVisible();
});
