import { defineConfig, devices } from '@playwright/test';

// Set PLAYWRIGHT_TEST_BASE_URL to test on another port (for example when 3000 is taken by
// another app). The server below is started on that same port, and a server that is already
// running there is only reused outside CI, so a test never silently talks to the wrong app.
const baseURL = process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://localhost:3000';
const port = new URL(baseURL).port || '3000';

/**
 * DDVS Frontend Core User Flows E2E Configuration.
 * Validates public document verifier, student OTP auth, staff login, and mobile viewports.
 * Every API call is mocked in the specs, so no backend is needed.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'html',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 5'] },
    },
  ],
  webServer: {
    // CI has already run `next build`, so serve that build; locally use the dev server.
    command: process.env.CI ? `npm run start -- -p ${port}` : `npm run dev -- -p ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
  },
});
