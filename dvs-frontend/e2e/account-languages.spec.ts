import { expect, test } from "@playwright/test";

test.beforeEach(async ({ context }) => {
  await context.route("**/api/v1/**", (route) => route.fulfill({ status: 401, json: { success: false, error: { message: "Invalid email or password" } } }));
});

const PAGES = [
  { path: "/register", fr: "Inscrivez votre établissement", rw: "Andikisha ikigo cyawe" },
  { path: "/login", fr: "Connexion établissement", rw: "Kwinjira ku kigo" },
  { path: "/forgot-password", fr: "Mot de passe oublié", rw: "Wibagiwe ijambo ry'ibanga" },
  { path: "/reset-password?token=abc", fr: "Choisissez un nouveau mot de passe", rw: "Hitamo ijambo ry'ibanga rishya" },
  { path: "/student/login", fr: "Portail du titulaire", rw: "Urubuga rwa nyir'inyandiko" },
  { path: "/privacy", fr: "Confidentialité", rw: "Ibanga ry'amakuru" },
  { path: "/terms", fr: "Conditions d'utilisation", rw: "Amategeko agenga imikoreshereze" },
];

test("account and legal pages follow the chosen language and fit the screen", async ({ page }) => {
  await page.goto("/privacy");
  await page.getByRole("button", { name: "Français" }).click();
  for (const language of ["fr", "rw"] as const) {
    if (language === "rw") await page.getByRole("button", { name: "Ikinyarwanda" }).click();
    for (const item of PAGES) {
      await page.goto(item.path);
      await expect(page.getByRole("heading", { level: 1, name: item[language] })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${language} ${item.path}`).toBeLessThanOrEqual(1);
    }
  }
});

test("a refused sign-in is explained in the chosen language", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Français" }).click();
  await page.getByLabel("E-mail").fill("someone@example.com");
  await page.getByLabel("Mot de passe", { exact: false }).first().fill("wrong-password");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByText("E-mail ou mot de passe incorrect").first()).toBeVisible();
});

test("privacy and terms are marked as drafts and can be reached from the home page, registration and holder sign-in", async ({ page }) => {
  for (const path of ["/privacy", "/terms"]) {
    await page.goto(path);
    await expect(page.getByRole("note")).toContainText("DRAFT: needs legal review");
  }
  await page.goto("/");
  await expect(page.locator("footer").getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
  await expect(page.locator("footer").getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  await page.goto("/student/login");
  await expect(page.getByRole("link", { name: "How we use your information" })).toHaveAttribute("href", "/privacy");
});

test("registration says what is missing beside the form, and links the terms before asking for agreement", async ({ page }) => {
  await page.goto("/register");
  const problem = page.locator("form").getByRole("alert");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(problem).toHaveText("Please enter the institution's full name (at least 3 characters).");

  await page.getByLabel("Institution Full Name").fill("Demo Technical College");
  await page.getByLabel("Institution Code").fill("DTC");
  await page.getByLabel("Institution Type").selectOption("University");
  await page.getByLabel("Registration Number").fill("REG/1");
  await page.getByLabel("Accreditation / Regulatory Body").fill("Example Council");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(problem).toHaveCount(0);

  await page.getByLabel("Official Institutional Email").fill("office@example.com");
  await page.getByLabel("Phone Number").fill("+250 000 000 000");
  await page.getByLabel("Physical Campus Address").fill("Example Street 1");
  await page.getByLabel("Applicant Full Name").fill("Aline Demo");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "/terms");
  await expect(page.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("target", "_blank");
});
