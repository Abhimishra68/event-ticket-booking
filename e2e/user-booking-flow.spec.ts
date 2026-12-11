import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'docs', 'screenshots');

test.describe('TC100 / TC88 / TC96 – Full User Booking Lifecycle in Real Browser', () => {
  test('registers user, verifies logout/login, searches with URL persistence, books tickets, cancels in My Bookings, and restores seats', async ({
    page,
  }) => {
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const uniqueEmail = `e2e.user.${Date.now()}.${Math.floor(Math.random() * 1000)}@example.com`;
    const password = 'E2eUserPass123!';

    // 1. Register brand-new user
    await page.goto('/register');
    await page.getByLabel(/full name/i).fill('E2E Playwright Buyer');
    await page.getByLabel(/^email$/i).fill(uniqueEmail);
    await page.getByLabel(/^password$/i).fill(password);
    await page.getByRole('button', { name: /create account/i }).click();

    await expect(page.getByRole('heading', { name: /upcoming events/i })).toBeVisible();

    // 2. Verify TC88 sold-out seeded event Book button is disabled with reason label
    const soldOutCard = page.locator('article').filter({ hasText: 'DEMO-SOLDOUT-01' });
    await expect(soldOutCard).toBeVisible();
    await expect(soldOutCard.getByRole('button', { name: /^book$/i })).toBeDisabled();
    await expect(soldOutCard.getByText(/sold out/i)).toBeVisible();

    // 3. Verify TC96 logout clears session & redirects to /login, then sign back in
    await page.getByRole('button', { name: /logout/i }).click();
    await expect(page.getByRole('heading', { name: /sign in to stagepass/i })).toBeVisible();
    const tokenAfterLogout = await page.evaluate(() => localStorage.getItem('stagepass_token'));
    expect(tokenAfterLogout).toBeNull();

    await page.getByLabel(/^email$/i).fill(uniqueEmail);
    await page.getByLabel(/^password$/i).fill(password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByRole('heading', { name: /upcoming events/i })).toBeVisible();

    // 4. Filter upcoming events and verify URL query param persistence across reload
    await page.getByLabel(/event name/i).fill('Arijit');
    await page.getByLabel(/category/i).selectOption('CONCERT');
    await page.getByRole('button', { name: /search events/i }).click();

    await expect(page).toHaveURL(/name=Arijit/);
    await expect(page).toHaveURL(/category=CONCERT/);
    await page.reload();
    await expect(page.getByLabel(/event name/i)).toHaveValue('Arijit');

    const targetCard = page.locator('article').filter({ hasText: 'DEMO-CON-01' });
    await expect(targetCard).toBeVisible();
    const seatsTextBefore = await targetCard.getByText(/\d+ seats left/i).innerText();
    const seatsBeforeMatch = /(\d+)\s+seats left/i.exec(seatsTextBefore);
    expect(seatsBeforeMatch).not.toBeNull();
    const initialSeats = Number(seatsBeforeMatch![1]);
    expect(initialSeats).toBeGreaterThanOrEqual(2);

    // 5. Book 2 tickets, verify live total calculation, confirm, and check decremented seats
    await page.setViewportSize({ width: 1280, height: 800 });
    await targetCard.getByRole('button', { name: /^book$/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const qtyInput = dialog.getByLabel(/number of tickets/i);
    await qtyInput.fill('2');
    await expect(dialog.getByText(/5,998/)).toBeVisible();

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'book-modal-desktop.png'), fullPage: false });
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'book-modal-mobile.png'), fullPage: false });
    await page.setViewportSize({ width: 1280, height: 800 });

    await dialog.getByRole('button', { name: /confirm booking/i }).click();
    await expect(dialog.getByText(/booking confirmed!/i)).toBeVisible();

    await dialog.getByRole('link', { name: /view my bookings/i }).click();
    await expect(page).toHaveURL(/\/bookings$/);
    await expect(page.getByRole('heading', { name: /my bookings/i })).toBeVisible();

    // 6. Verify booking card in My Bookings and cancel via confirmation modal
    const myBookingCard = page.locator('article').filter({ hasText: 'DEMO-CON-01' }).first();
    await expect(myBookingCard).toBeVisible();
    await expect(myBookingCard.getByText('CONFIRMED')).toBeVisible();
    await expect(myBookingCard.getByText(/2 tickets/i)).toBeVisible();
    await expect(myBookingCard.getByText(/5,998/)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'bookings-desktop.png'), fullPage: false });

    await page.setViewportSize({ width: 375, height: 812 });
    await expect(myBookingCard).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'bookings-mobile.png'), fullPage: false });
    await page.setViewportSize({ width: 1280, height: 800 });

    await myBookingCard.getByRole('button', { name: /cancel booking/i }).click();
    const cancelDialog = page.getByRole('dialog');
    await expect(cancelDialog).toBeVisible();
    await cancelDialog.getByRole('button', { name: /confirm cancellation/i }).click();

    await expect(myBookingCard.getByText('CANCELLED', { exact: true })).toBeVisible();
    await expect(myBookingCard.getByRole('button', { name: /cancel booking/i })).toHaveCount(0);

    // 7. Return to dashboard and verify seats restored back cleanly
    await page.getByRole('link', { name: /browse events/i }).click();
    await expect(page.getByRole('heading', { name: /upcoming events/i })).toBeVisible();
    const refreshedCard = page.locator('article').filter({ hasText: 'DEMO-CON-01' });
    await expect(refreshedCard.getByText(`${initialSeats} seats left`)).toBeVisible();
  });
});
