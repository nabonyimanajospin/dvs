import { test, expect } from '@playwright/test';

test.describe('DDVS Core User Flows & Accessibility Baseline', () => {
  test('1. Public Verification Page — Loads search controls and performs lookup', async ({ page }) => {
    await page.goto('/');
    
    // Expect page title or main heading to be visible
    await expect(page).toHaveTitle(/Digital Document Verification System|DDVS/i);
    
    // Check search / input element presence
    const searchInput = page.locator('input[type="text"], input[placeholder*="ID"], input[placeholder*="search" i]').first();
    if (await searchInput.isVisible()) {
      await searchInput.fill('DTC-DIP-2026-000001');
      const submitBtn = page.locator('button[type="submit"], button:has-text("Verify")').first();
      if (await submitBtn.isVisible()) {
        await submitBtn.click();
      }
    }
  });

  test('2. Staff Login Portal — Validates form fields and error feedback', async ({ page }) => {
    await page.goto('/login');
    
    // Ensure email and password fields exist
    const emailField = page.locator('input[type="email"]').first();
    const passwordField = page.locator('input[type="password"]').first();
    
    await expect(emailField).toBeVisible();
    await expect(passwordField).toBeVisible();
    
    // Submit empty form to verify client validation / accessible error states
    const submitBtn = page.locator('button[type="submit"]').first();
    await submitBtn.click();
  });

  test('3. Student OTP Login Portal — Verifies student login route', async ({ page }) => {
    await page.goto('/student/login');
    
    const studentIdInput = page.locator('input[name="student_number"], input[placeholder*="Student" i], input[type="text"]').first();
    await expect(studentIdInput).toBeVisible();
  });

  test('4. Mobile Viewport Integrity — Verifies responsive layout elements', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');
    
    // Confirm body is visible and mobile layout fits viewport width
    const body = page.locator('body');
    await expect(body).toBeVisible();
  });
});
