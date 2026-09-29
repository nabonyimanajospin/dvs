import { defineConfig, devices } from "@playwright/test";

// Production UI with controlled API replies; no real accounts or payments.
export default defineConfig({
  testDir: "./e2e",
  testMatch: ["auth-recovery.spec.ts", "admin-navigation.spec.ts"],
  workers: 1,
  reporter: "list",
  use: { baseURL: "http://localhost:3100", channel: process.env.PLAYWRIGHT_CHANNEL || undefined, screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 5"] } },
  ],
  webServer: { command: "npm run start -- -p 3100", url: "http://localhost:3100/login", reuseExistingServer: false, timeout: 60000 },
});
