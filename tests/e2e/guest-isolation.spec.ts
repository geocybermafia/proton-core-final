import { test, expect } from '@playwright/test';

const PROTECTED_ROUTES = [
  '/dashboard',
  '/organizer',
  '/blueprints',
  '/profile',
  '/settings',
  '/commercial',
  '/business-hub',
  '/magnifier',
  '/personas',
  '/creative-studio',
  '/image',
  '/copywriting',
  '/translator',
  '/nonexistent-workspace-page',
];

test.describe('Guest Isolation & Route Authorization (Desktop & Mobile)', () => {
  test('1. Unauthenticated guest visiting any protected or unknown URL is redirected to / with Auth Modal and zero private UI', async ({ page }) => {
    for (const route of PROTECTED_ROUTES) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });

      // Wait until auth settles and guard redirects away from protected route
      await expect(page).toHaveURL(/\/$/, { timeout: 10000 });

      // Auth modal must open for blocked protected URL
      const emailInput = page.locator('input[type="email"]');
      await expect(emailInput).toBeVisible({ timeout: 5000 });

      // Intended URL must be saved in sessionStorage for post-login return
      const pendingRedirect = await page.evaluate(() => sessionStorage.getItem('proton_pending_auth_route'));
      expect(pendingRedirect).toBe(route);

      // Workspace Sidebar and MobileBottomNav must NOT exist
      await expect(page.getByTestId('workspace-sidebar')).toHaveCount(0);
      await expect(page.locator('nav[aria-label="Primary mobile navigation"], nav[aria-label="საერთო მობილური ნავიგაცია"]')).toHaveCount(0);

      // Dismissing Auth Modal keeps guest on Landing Page and clears pending redirect
      const backdrop = page.locator('div.fixed.inset-0.z-\\[250\\]');
      await backdrop.click({ position: { x: 10, y: 10 } });
      await expect(emailInput).not.toBeVisible({ timeout: 5000 });

      const clearedRedirect = await page.evaluate(() => sessionStorage.getItem('proton_pending_auth_route'));
      expect(clearedRedirect).toBeNull();
    }
  });

  test('2. Guest on /market-hub (Desktop) has no workspace Sidebar/MobileBottomNav, keeps Market UI, and Home returns to /', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/market-hub', { waitUntil: 'domcontentloaded' });

    await expect(page).toHaveURL(/\/market-hub/, { timeout: 10000 });

    // Workspace Sidebar and MobileBottomNav must NOT render for guests
    await expect(page.getByTestId('workspace-sidebar')).toHaveCount(0);
    await expect(page.locator('nav[aria-label="Primary mobile navigation"], nav[aria-label="საერთო მობილური ნავიგაცია"]')).toHaveCount(0);

    // MarketHub own UI remains intact (search + Home button)
    const searchInput = page.locator('input[placeholder*="Search"], input[placeholder*="ძებნა"]').first();
    await expect(searchInput).toBeVisible({ timeout: 8000 });

    const homeButton = page.locator('button[title="Return to Home"], button[title="მთავარ გვერდზე დაბრუნება"]').first();
    await expect(homeButton).toBeVisible();
    await homeButton.click();

    await expect(page).toHaveURL(/\/$/, { timeout: 8000 });
  });

  test('3. Guest on /market-hub (Mobile 375x812) sees zero workspace MobileBottomNav', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/market-hub', { waitUntil: 'domcontentloaded' });

    await expect(page).toHaveURL(/\/market-hub/, { timeout: 10000 });
    await expect(page.getByTestId('workspace-sidebar')).toHaveCount(0);
    await expect(page.locator('nav[aria-label="Primary mobile navigation"], nav[aria-label="საერთო მობილური ნავიგაცია"]')).toHaveCount(0);
    await expect(page.locator('#mobile-nav-drawer')).toHaveCount(0);
  });

  test('4. Guest on /clips (Desktop & Mobile) sees zero workspace Sidebar/MobileBottomNav, keeps Clips UI, Sign In opens Auth Modal, and Home goes to /', async ({ page }) => {
    // Desktop
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/clips', { waitUntil: 'domcontentloaded' });

    await expect(page).toHaveURL(/\/clips/, { timeout: 10000 });
    await expect(page.getByTestId('clips-view')).toBeVisible({ timeout: 10000 });

    await expect(page.getByTestId('workspace-sidebar')).toHaveCount(0);
    await expect(page.locator('nav[aria-label="Primary mobile navigation"], nav[aria-label="საერთო მობილური ნავიგაცია"]')).toHaveCount(0);
    await expect(page.locator('button[aria-label="Toggle sidebar"], button[aria-label="გვერდითი მენიუს გადართვა"]')).toHaveCount(0);

    // Sign In button in guest Clips header opens Auth Modal cleanly
    const signInButton = page.locator('header button:has-text("Sign In"), header button:has-text("შესვლა")').first();
    await expect(signInButton).toBeVisible();
    await signInButton.click();
    await expect(page.locator('input[type="email"]')).toBeVisible({ timeout: 5000 });

    // Close modal
    await page.locator('div.fixed.inset-0.z-\\[250\\]').click({ position: { x: 10, y: 10 } });
    await expect(page.locator('input[type="email"]')).not.toBeVisible({ timeout: 5000 });

    // Mobile check on /clips
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator('nav[aria-label="Primary mobile navigation"], nav[aria-label="საერთო მობილური ნავიგაცია"]')).toHaveCount(0);
    await expect(page.locator('button[aria-controls="mobile-nav-drawer"]')).toHaveCount(0);

    // Home button navigates to / (not /dashboard)
    const homeButton = page.locator('button[aria-label="Back to home"], button[aria-label="მთავარ გვერდზე დაბრუნება"]').first();
    await expect(homeButton).toBeVisible();
    await homeButton.click();
    await expect(page).toHaveURL(/\/$/, { timeout: 8000 });
  });

  test('5. Public profile /u/:handle remains accessible to guests without auth redirect', async ({ page }) => {
    await page.goto('/u/proton-creator', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/u\/proton-creator/, { timeout: 10000 });
    await expect(page.getByTestId('workspace-sidebar')).toHaveCount(0);
    await expect(page.locator('nav[aria-label="Primary mobile navigation"], nav[aria-label="საერთო მობილური ნავიგაცია"]')).toHaveCount(0);
  });
});
