import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'docs', 'screenshots');

test.describe('REQ-E2E-02 / TC82 / TC90 – Admin Lifecycle, XSS Safety & Multi-Viewport Responsiveness', () => {
  test('exercises admin create/edit/add-seats/delete, proves XSS scripts do not execute in Chrome, and validates responsive layouts with screenshots', async ({
    page,
  }) => {
    mkdirSync(SCREENSHOT_DIR, { recursive: true });

    const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@eventbooking.dev';
    const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'AdminPass123!';
    const e2eCode = `E2E-XSS-${Date.now()}`;
    const xssTitle = '<img src=x onerror="window.__xssFired=true"> E2E Gala <script>window.__xssFired=true</script>';

    // 1. Capture desktop login screenshot and sign in as seeded ADMIN
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/login');
    await page.getByLabel(/^email$/i).fill(adminEmail);
    await page.getByLabel(/^password$/i).fill(adminPassword);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByRole('heading', { name: /upcoming events/i })).toBeVisible();
    await expect(page.locator('article').first()).toBeVisible();

    // Capture clean desktop dashboard screenshot for README.md
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'dashboard-desktop.png'), fullPage: false });

    // Check TC90 responsive layout across desktop, tablet, mobile on /, /bookings, /admin
    const viewports = [
      { name: 'desktop', width: 1280, height: 800 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'mobile', width: 375, height: 812 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of ['/', '/bookings', '/admin']) {
        await page.goto(route);
        await expect(page.locator('#main-content')).toBeVisible();
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
        if (vp.name === 'mobile' && route === '/admin') {
          await expect(page.getByRole('heading', { name: /admin event management/i })).toBeVisible();
          await expect(page.locator('article').first()).toBeVisible();
          await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'admin-mobile.png'), fullPage: false });
        }
      }
      if (vp.name === 'mobile') {
        await page.goto('/');
        await expect(page.locator('article').first()).toBeVisible();
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'dashboard-mobile.png'), fullPage: false });

        // Open and close mobile nav drawer cleanly
        await page.getByRole('button', { name: /toggle navigation menu/i }).click();
        await expect(page.getByRole('navigation', { name: /mobile navigation/i })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('navigation', { name: /mobile navigation/i })).toBeHidden();
      }
    }

    // Return to desktop for Admin CRUD + XSS test
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: /admin event management/i })).toBeVisible();
    await expect(page.locator('article').first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'admin-desktop.png'), fullPage: false });

    // 2. Create event with XSS payload in name (TC82)
    await page.getByRole('button', { name: /create event/i }).click();
    const createDialog = page.getByRole('dialog');
    await createDialog.getByLabel(/event code/i).fill(e2eCode);
    await createDialog.getByLabel(/event name/i).fill(xssTitle);
    await createDialog.getByLabel(/venue/i).fill('E2E Test Dome');
    await createDialog.getByLabel(/category/i).selectOption('CONCERT');
    await createDialog.getByLabel(/date & time/i).fill('2028-05-15T18:00');
    await createDialog.getByLabel(/ticket price/i).fill('1000');
    await createDialog.getByLabel(/seats available/i).fill('40');
    await createDialog.getByRole('button', { name: /save event/i }).click();

    const adminCard = page.locator('article').filter({ hasText: e2eCode });
    await expect(adminCard).toBeVisible();

    // 3. Edit metadata & price with read-only seats (ADR-003)
    await adminCard.getByRole('button', { name: /^edit$/i }).click();
    const editDialog = page.getByRole('dialog');
    await expect(editDialog.getByLabel(/seats available/i)).toBeDisabled();
    await editDialog.getByLabel(/ticket price/i).fill('1200');
    await editDialog.getByRole('button', { name: /save event/i }).click();
    await expect(editDialog).toBeHidden();
    await expect(adminCard.getByText(/1,200/)).toBeVisible();

    // 4. Add 10 seats -> 50 seats
    await adminCard.getByRole('button', { name: /add seats/i }).click();
    const addSeatsDialog = page.getByRole('dialog');
    await addSeatsDialog.getByLabel(/seats to add/i).fill('10');
    await addSeatsDialog.getByRole('button', { name: /confirm add seats/i }).click();
    await expect(addSeatsDialog).toBeHidden();
    await expect(adminCard.getByText(/\b50\b/)).toBeVisible();

    // 5. Verify on user dashboard that XSS never executed and 50 seats appear, then book 1 ticket
    await page.goto('/');
    const dashCard = page.locator('article').filter({ hasText: e2eCode });
    await expect(dashCard).toBeVisible();
    await expect(dashCard.getByText(/50 seats left/i)).toBeVisible();
    const xssFired = await page.evaluate(
      () => (window as unknown as { __xssFired?: unknown }).__xssFired,
    );
    expect(xssFired).toBeUndefined();

    await dashCard.getByRole('button', { name: /^book$/i }).click();
    const bookDialog = page.getByRole('dialog');
    await bookDialog.getByRole('button', { name: /confirm booking/i }).click();
    await expect(bookDialog.getByText(/booking confirmed!/i)).toBeVisible();
    await bookDialog.getByRole('button', { name: /done/i }).click();

    // 6. Soft-delete the temporary test event cleanly via ADR-002 dialog (cancelling the booking)
    await page.goto('/admin');
    const delCard = page.locator('article').filter({ hasText: e2eCode });
    await delCard.getByRole('button', { name: /^delete$/i }).click();
    const deleteDialog = page.getByRole('dialog');
    await expect(deleteDialog.getByText(/ADR-002/i)).toBeVisible();
    await deleteDialog.getByRole('button', { name: /confirm delete/i }).click();
    await expect(delCard).toHaveCount(0);

    // 7. Verify booking transitioned to CANCELLED in My Bookings
    await page.goto('/bookings');
    await expect(page.getByRole('heading', { name: /my bookings/i })).toBeVisible();
    const deletedEventBooking = page.locator('article').filter({ hasText: e2eCode }).first();
    await expect(deletedEventBooking).toBeVisible();
    await expect(deletedEventBooking.getByText('CANCELLED', { exact: true })).toBeVisible();
    await expect(deletedEventBooking.getByText(/event cancelled by organizer/i)).toBeVisible();
  });
});
