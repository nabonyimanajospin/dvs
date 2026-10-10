import { expect, test } from "@playwright/test";

const LONG = "W".repeat(300);

test("admin support thread wraps long tokens and offers in-app reply", async ({ page, isMobile }) => {
  test.skip(isMobile, "Overflow check is for the two-column desktop inbox.");

  await page.context().addCookies([
    { name: "access_token", value: "test.access.token", url: "http://localhost:3000" },
  ]);

  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) {
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: "test-admin",
            email: "admin@example.test",
            role: "super_admin",
            institution_id: null,
            terms_agreed: true,
            must_change_password: false,
          },
        },
      });
    }
    if (path.endsWith("/admin/support/messages") && route.request().method() === "GET") {
      return route.fulfill({
        json: {
          success: true,
          data: {
            unread_count: 1,
            messages: [
              {
                id: "msg-1",
                institution_id: "inst-1",
                institution_name: "Overflow College",
                institution_code: "OVR",
                sender_email: "reg@overflow.example",
                sender_role: "registrar",
                subject: `Help ${LONG}`,
                body: LONG,
                status: "open",
                admin_read_at: null,
                created_at: "2026-10-06T12:00:00",
                replies: [],
              },
            ],
          },
        },
      });
    }
    if (path.endsWith("/read") && route.request().method() === "PATCH") {
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: "msg-1",
            institution_id: "inst-1",
            institution_name: "Overflow College",
            institution_code: "OVR",
            sender_email: "reg@overflow.example",
            sender_role: "registrar",
            subject: `Help ${LONG}`,
            body: LONG,
            status: "read",
            admin_read_at: "2026-10-06T12:01:00",
            created_at: "2026-10-06T12:00:00",
            replies: [],
          },
        },
      });
    }
    if (path.endsWith("/reply") && route.request().method() === "POST") {
      const payload = route.request().postDataJSON() as { body: string };
      return route.fulfill({
        json: {
          success: true,
          data: {
            id: "msg-1",
            institution_id: "inst-1",
            institution_name: "Overflow College",
            sender_email: "reg@overflow.example",
            sender_role: "registrar",
            subject: `Help ${LONG}`,
            body: LONG,
            status: "answered",
            admin_read_at: "2026-10-06T12:01:00",
            created_at: "2026-10-06T12:00:00",
            replies: [
              {
                id: "r-1",
                author_role: "super_admin",
                body: payload.body,
                created_at: "2026-10-06T12:02:00",
                read_at: null,
              },
            ],
          },
        },
      });
    }
    return route.fulfill({ status: 503, json: { success: false } });
  });

  await page.goto("/admin?tab=support");
  await page.getByRole("button", { name: /Help WWW/ }).click();
  const body = page.getByTestId("support-message-body");
  await expect(body).toBeVisible();
  const box = await body.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeLessThan(700);
  const overflow = await body.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(2);
  await page.screenshot({ path: "test-results/support-overflow-after.png" });

  await page.getByLabel("Reply in DDVS").fill("We can help with billing on the starter plan.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText("We can help with billing on the starter plan.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reply by Email" })).toBeVisible();
});
