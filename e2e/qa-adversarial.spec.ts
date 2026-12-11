import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API_BASE = 'http://localhost:4000/api';
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@eventbooking.dev';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? 'AdminPass123!';
const USER_EMAIL = process.env.SEED_USER_EMAIL ?? 'user@eventbooking.dev';
const USER_PASSWORD = process.env.SEED_USER_PASSWORD ?? 'UserPass123!';

interface ApiEvent {
  id: string;
  code: string;
  name: string;
  seatsAvailable: number;
}

async function apiLogin(
  request: APIRequestContext,
  email: string,
  password: string,
): Promise<{ token: string }> {
  const res = await request.post(`${API_BASE}/auth/login`, {
    data: { email, password },
  });
  expect(res.ok(), `Expected login for ${email} to succeed`).toBeTruthy();
  const body = (await res.json()) as { token: string };
  return body;
}

async function createTempEvent(
  request: APIRequestContext,
  adminToken: string,
  overrides: {
    code: string;
    name: string;
    seatsAvailable: number;
    ticketPricePaise?: number;
  },
): Promise<ApiEvent> {
  const res = await request.post(`${API_BASE}/events`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    data: {
      code: overrides.code,
      name: overrides.name,
      venue: 'QA Main Auditorium, Bengaluru',
      category: 'CONCERT',
      startsAt: '2027-10-15T18:30:00.000Z',
      ticketPricePaise: overrides.ticketPricePaise ?? 50000,
      seatsAvailable: overrides.seatsAvailable,
    },
  });
  expect(res.status(), `Expected temp event ${overrides.code} to be created`).toBe(201);
  return (await res.json()) as ApiEvent;
}

async function deleteTempEvent(
  request: APIRequestContext,
  adminToken: string,
  eventId: string,
): Promise<void> {
  await request.delete(`${API_BASE}/events/${eventId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

async function loginThroughUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page.getByRole('heading', { name: /upcoming events/i })).toBeVisible();
}

async function filterToSingleEvent(page: Page, query: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Event Name' }).fill(query);
  await page.getByRole('button', { name: 'Search Events' }).click();
  await expect(page.getByRole('heading', { name: query })).toBeVisible();
}

test.describe('Adversarial QA & Journey 2 E2E Flows', () => {
  test('Journey 2: refuses booking more seats than available (UI guard + server 409 conflict)', async ({
    page,
    request,
  }) => {
    const suffix = Date.now().toString().slice(-6);
    const code = `E2E-OVER-${suffix}`;
    const name = `QA Overbook ${suffix}`;
    const { token: adminToken } = await apiLogin(request, ADMIN_EMAIL, ADMIN_PASSWORD);
    const created = await createTempEvent(request, adminToken, {
      code,
      name,
      seatsAvailable: 2,
    });

    try {
      await loginThroughUi(page, USER_EMAIL, USER_PASSWORD);
      await filterToSingleEvent(page, name);

      await page.getByRole('button', { name: /^book$/i }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      const qtyInput = dialog.getByLabel(/number of tickets/i);
      await qtyInput.fill('3');
      await dialog.getByRole('button', { name: /confirm booking/i }).click();
      await expect(dialog.getByRole('alert')).toContainText(
        /please enter a whole number between 1 and 2/i,
      );
      await expect(dialog.getByText(/booking confirmed!/i)).not.toBeVisible();

      // Leave modal open at 2 seats while another request consumes 1 seat server-side
      await qtyInput.fill('2');
      const bookOneRes = await request.post(`${API_BASE}/events/${created.id}/book`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: { tickets: 1 },
      });
      expect(bookOneRes.status()).toBe(201);

      await dialog.getByRole('button', { name: /confirm booking/i }).click();
      await expect(dialog.getByRole('alert')).toContainText(/not enough seats/i);
      await expect(dialog.getByText(/booking confirmed!/i)).not.toBeVisible();
      await expect(dialog).toContainText(/1 seats available/i);
    } finally {
      await deleteTempEvent(request, adminToken, created.id);
    }
  });

  test('Adversarial inputs: wildcard searches and weird ticket quantities fail cleanly without breaking UI', async ({
    page,
    request,
  }) => {
    const suffix = Date.now().toString().slice(-6);
    const code = `E2E-WEIRD-${suffix}`;
    const name = `QA Weird Inputs ${suffix}`;
    const { token: adminToken } = await apiLogin(request, ADMIN_EMAIL, ADMIN_PASSWORD);
    const created = await createTempEvent(request, adminToken, {
      code,
      name,
      seatsAvailable: 4,
    });

    try {
      await loginThroughUi(page, USER_EMAIL, USER_PASSWORD);

      // SQL LIKE wildcard characters must not match unrelated events or crash the endpoint
      await page.getByRole('textbox', { name: 'Event Name' }).fill('%%%___');
      await page.getByRole('button', { name: 'Search Events' }).click();
      await expect(page.getByText(/no upcoming events match your search/i)).toBeVisible();

      await filterToSingleEvent(page, name);
      await page.getByRole('button', { name: /^book$/i }).first().click();
      const dialog = page.getByRole('dialog');
      const qtyInput = dialog.getByLabel(/number of tickets/i);
      const confirmBtn = dialog.getByRole('button', { name: /confirm booking/i });

      for (const badQty of ['0', '-2', '1.5', '1e2', '']) {
        await qtyInput.evaluate((el, value) => {
          const input = el as HTMLInputElement;
          input.type = 'text';
          const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
          descriptor?.set?.call(input, value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }, badQty);
        await confirmBtn.click();
        await expect(dialog.getByRole('alert')).toContainText(
          /please enter a whole number between 1 and 4/i,
        );
      }

      // Recover cleanly with valid quantity
      await qtyInput.evaluate((el) => {
        const input = el as HTMLInputElement;
        input.type = 'number';
      });
      await qtyInput.fill('2');
      await confirmBtn.click();
      await expect(dialog.getByRole('heading', { name: /booking confirmed/i })).toBeVisible();
    } finally {
      await deleteTempEvent(request, adminToken, created.id);
    }
  });

  test('Adversarial double-click on Confirm Booking creates only one booking', async ({
    page,
    request,
  }) => {
    const suffix = Date.now().toString().slice(-6);
    const code = `E2E-DBL-${suffix}`;
    const name = `QA Double Click ${suffix}`;
    const { token: adminToken } = await apiLogin(request, ADMIN_EMAIL, ADMIN_PASSWORD);
    const created = await createTempEvent(request, adminToken, {
      code,
      name,
      seatsAvailable: 5,
    });

    try {
      await loginThroughUi(page, USER_EMAIL, USER_PASSWORD);
      await filterToSingleEvent(page, name);

      await page.getByRole('button', { name: /^book$/i }).first().click();
      const dialog = page.getByRole('dialog');
      const confirmBtn = dialog.getByRole('button', { name: /confirm booking/i });

      // Dispatch two rapid submit clicks before modal closes or finishes
      await confirmBtn.dblclick();

      await expect(dialog.getByRole('heading', { name: /booking confirmed/i })).toBeVisible();
      await dialog.getByRole('button', { name: /close booking dialog|done/i }).first().click();
      await expect(page.getByText(/4 seats left/i).first()).toBeVisible();

      await page.goto('/bookings');
      await expect(page.getByRole('heading', { name: /my bookings/i })).toBeVisible();
      const matchingEntries = page.getByText(name);
      await expect(matchingEntries).toHaveCount(1);
    } finally {
      await deleteTempEvent(request, adminToken, created.id);
    }
  });

  test('Adversarial expired token mid-session clears session and redirects cleanly to /login', async ({
    page,
  }) => {
    await loginThroughUi(page, USER_EMAIL, USER_PASSWORD);

    // Replace active session token in localStorage with an expired JWT
    await page.evaluate(() => {
      const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
      const payload = btoa(
        JSON.stringify({
          sub: '00000000-0000-0000-0000-000000000001',
          email: 'user@eventbooking.dev',
          role: 'USER',
          exp: Math.floor(Date.now() / 1000) - 3600,
        }),
      );
      localStorage.setItem('stagepass_token', `${header}.${payload}.invalid-sig`);
    });

    await page.locator('button:not([disabled]):text-is("Book")').first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /confirm booking/i }).click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: /sign in/i })).toBeVisible();
    const storedToken = await page.evaluate(() => localStorage.getItem('stagepass_token'));
    expect(storedToken).toBeNull();
  });

  test('Two browser tabs race for the last seat: winner confirms, loser gets 409 and live 0-seat sync', async ({
    browser,
    request,
  }) => {
    const suffix = Date.now().toString().slice(-6);
    const code = `E2E-LAST-${suffix}`;
    const name = `QA Last Seat ${suffix}`;
    const { token: adminToken } = await apiLogin(request, ADMIN_EMAIL, ADMIN_PASSWORD);
    const created = await createTempEvent(request, adminToken, {
      code,
      name,
      seatsAvailable: 1,
    });

    const racerEmail = `qa.racer.${suffix}@example.com`;
    const registerRes = await request.post(`${API_BASE}/auth/register`, {
      data: {
        name: `QA Racer ${suffix}`,
        email: racerEmail,
        password: 'RacerPass123!',
      },
    });
    expect(registerRes.status()).toBe(201);

    const contextA = await browser.newContext();
    const contextB = await browser.newContext();

    try {
      const tabA = await contextA.newPage();
      const tabB = await contextB.newPage();

      await loginThroughUi(tabA, USER_EMAIL, USER_PASSWORD);
      await loginThroughUi(tabB, racerEmail, 'RacerPass123!');

      await filterToSingleEvent(tabA, name);
      await filterToSingleEvent(tabB, name);

      // Both tabs open BookModal showing 1 seat available
      await tabA.getByRole('button', { name: /^book$/i }).first().click();
      await tabB.getByRole('button', { name: /^book$/i }).first().click();

      const dialogA = tabA.getByRole('dialog');
      const dialogB = tabB.getByRole('dialog');
      await expect(dialogA).toContainText(/1 seats available/i);
      await expect(dialogB).toContainText(/1 seats available/i);

      // Tab A takes the last seat
      await dialogA.getByRole('button', { name: /confirm booking/i }).click();
      await expect(dialogA.getByRole('heading', { name: /booking confirmed/i })).toBeVisible();

      // Tab B clicks Confirm Booking against stale UI -> server refuses with 409 & modal syncs to 0
      await dialogB.getByRole('button', { name: /confirm booking/i }).click();
      await expect(dialogB.getByRole('alert')).toContainText(/not enough seats/i);
      await expect(dialogB.getByText(/booking confirmed!/i)).not.toBeVisible();
      await expect(dialogB).toContainText(/0 seats available/i);
      await expect(dialogB.getByRole('button', { name: /sold out|confirm booking/i })).toBeDisabled();
    } finally {
      await contextA.close();
      await contextB.close();
      await deleteTempEvent(request, adminToken, created.id);
    }
  });

  test('Latency and connection-drop recovery on booking shows loading, recovers without duplicate booking, and succeeds on retry', async ({
    page,
    request,
  }) => {
    const suffix = Date.now().toString().slice(-6);
    const code = `E2E-REC-${suffix}`;
    const name = `QA Recovery Event ${suffix}`;
    const { token: adminToken } = await apiLogin(request, ADMIN_EMAIL, ADMIN_PASSWORD);
    const created = await createTempEvent(request, adminToken, {
      code,
      name,
      seatsAvailable: 6,
    });

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    try {
      await loginThroughUi(page, USER_EMAIL, USER_PASSWORD);
      await filterToSingleEvent(page, name);

      let bookAttempts = 0;
      await page.route(`**/api/events/${created.id}/book`, async (route) => {
        bookAttempts += 1;
        if (bookAttempts === 1) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          await route.abort('connectionreset');
          return;
        }
        await route.continue();
      });

      await page.getByRole('button', { name: /^book$/i }).first().click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: /confirm booking/i }).click();

      // Slow in-flight request shows disabled submitting state before failing cleanly
      await expect(dialog.getByRole('button', { name: /confirming/i })).toBeDisabled();
      await expect(dialog.getByRole('alert')).toContainText(/could not complete booking|timed out/i);
      await expect(dialog.getByRole('heading', { name: /booking confirmed/i })).not.toBeVisible();

      // Retry succeeds cleanly and decrements seats strictly once
      await dialog.getByRole('button', { name: /confirm booking/i }).click();
      await expect(dialog.getByRole('heading', { name: /booking confirmed/i })).toBeVisible();
      await dialog.getByRole('button', { name: /done/i }).click();

      await expect(page.getByText(/5 seats left/i).first()).toBeVisible();
      expect(bookAttempts).toBe(2);
      expect(pageErrors).toEqual([]);
    } finally {
      await page.unroute(`**/api/events/${created.id}/book`);
      await deleteTempEvent(request, adminToken, created.id);
    }
  });

  test('Browser refresh, Back/Forward navigation, and invalid URL filter recovery stay consistent', async ({
    page,
    request,
  }) => {
    const suffix = Date.now().toString().slice(-6);
    const code = `E2E-NAV-${suffix}`;
    const name = `QA Nav Concert ${suffix}`;
    const { token: adminToken } = await apiLogin(request, ADMIN_EMAIL, ADMIN_PASSWORD);
    const created = await createTempEvent(request, adminToken, {
      code,
      name,
      seatsAvailable: 4,
    });

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    try {
      await loginThroughUi(page, USER_EMAIL, USER_PASSWORD);
      await page.getByRole('textbox', { name: 'Event Name' }).fill(name);
      await page.getByLabel(/category/i).selectOption('CONCERT');
      await page.getByRole('button', { name: 'Search Events' }).click();

      await expect(page).toHaveURL(/category=CONCERT/);
      await expect(page.getByRole('heading', { name })).toBeVisible();

      // Reload preserves URL query & matching results
      await page.reload();
      await expect(page.getByRole('textbox', { name: 'Event Name' })).toHaveValue(name);
      await expect(page.getByRole('heading', { name })).toBeVisible();

      // Visiting invalid price range in URL clears stale cards and offers Clear filters
      await page.goto('/?minPrice=5000&maxPrice=100');
      await expect(page.getByRole('alert')).toContainText(/minimum price cannot exceed/i);
      await expect(page.getByRole('button', { name: /^retry$/i })).not.toBeVisible();
      await expect(page.getByRole('heading', { name })).not.toBeVisible();

      await page.getByRole('button', { name: /clear filters/i }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('heading', { name: /upcoming events/i })).toBeVisible();

      // Back -> invalid URL, Back again -> filtered URL
      await page.goBack();
      await expect(page).toHaveURL(/minPrice=5000/);
      await page.goBack();
      await expect(page).toHaveURL(/category=CONCERT/);
      await expect(page.getByRole('heading', { name })).toBeVisible();
      expect(pageErrors).toEqual([]);
    } finally {
      await deleteTempEvent(request, adminToken, created.id);
    }
  });

  test('Keyboard navigation traps focus inside BookModal and returns focus on Escape', async ({
    page,
    request,
  }) => {
    const suffix = Date.now().toString().slice(-6);
    const code = `E2E-KBD-${suffix}`;
    const name = `QA Keyboard ${suffix}`;
    const { token: adminToken } = await apiLogin(request, ADMIN_EMAIL, ADMIN_PASSWORD);
    const created = await createTempEvent(request, adminToken, {
      code,
      name,
      seatsAvailable: 4,
    });

    try {
      await loginThroughUi(page, USER_EMAIL, USER_PASSWORD);
      await filterToSingleEvent(page, name);

      const bookBtn = page.getByRole('button', { name: /^book$/i }).first();
      await bookBtn.focus();
      await page.keyboard.press('Enter');

      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      const focusInsideOnOpen = await page.evaluate(() =>
        Boolean(document.querySelector('[role="dialog"]')?.contains(document.activeElement)),
      );
      expect(focusInsideOnOpen).toBe(true);

      for (let i = 0; i < 8; i += 1) {
        await page.keyboard.press('Tab');
        const insideDuringTab = await page.evaluate(() =>
          Boolean(document.querySelector('[role="dialog"]')?.contains(document.activeElement)),
        );
        expect(insideDuringTab).toBe(true);
      }

      await page.keyboard.press('Shift+Tab');
      const insideAfterShiftTab = await page.evaluate(() =>
        Boolean(document.querySelector('[role="dialog"]')?.contains(document.activeElement)),
      );
      expect(insideAfterShiftTab).toBe(true);

      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await expect(bookBtn).toBeFocused();
    } finally {
      await deleteTempEvent(request, adminToken, created.id);
    }
  });
});
