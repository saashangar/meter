import { expect, test, type Page } from '@playwright/test';
import { adminKey, needOf, signedIn } from './auth';

// Runs on the seeded demo: Doug's Dental has cost $190 against his $149 this
// month. These tests cap him and put him back, so they run in order.
test.describe.configure({ mode: 'serial' });

const monthLong = () => new Date().toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' });
let doug = '';

test.beforeAll(async ({ request }) => {
  doug = (await needOf(request, "Doug's Dental")).customerId;
});
test.afterAll(async ({ request }) => {
  // leave Doug with no cap and no link, as seeded
  await request.delete(`/api/v1/admin/customers/${doug}/cap`, { headers: { 'x-admin-key': adminKey } });
  await request.delete(`/api/v1/admin/customers/${doug}/buyer-link`, { headers: { 'x-admin-key': adminKey } });
});

const capOf = async (request: import('@playwright/test').APIRequestContext) =>
  (await (await request.get(`/api/v1/admin/customers/${doug}/cap`, { headers: { 'x-admin-key': adminKey } })).json()).data;

test.describe('the console', () => {
  test.beforeEach(async ({ page }) => signedIn(page));

  test("Doug's cap: set it, he goes to the cheaper model, Undo takes it back", async ({ page, request }) => {
    await page.goto(`/app/#c/${doug}`);
    const card = page.locator('#cap');
    await expect(card).toContainText('No cap');
    await card.getByRole('button', { name: 'Set a cap' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText("Set Doug's Dental's cap");
    await dialog.getByLabel(/cheaper model at/).fill('160');
    await dialog.getByLabel(/Past this/).fill('200');
    await dialog.getByRole('button', { name: 'Save the cap' }).click();

    await expect(page.getByText("Doug's Dental is past the cheaper-model point")).toBeVisible();
    await expect(card).toContainText('At $160.00, new calls go to the cheaper model.');
    await expect(card).toContainText('Reached this month');
    await expect(card).toContainText('A call that has already started always finishes');
    await expect(page.locator('.switch-ev').first()).toContainText('Switched to the cheaper model');
    expect(await capOf(request)).toMatchObject({ decision: 'go_cheap', cap: { goCheapFrom: 160, handOffFrom: 200 } });

    // the founder's app asks before a new call, and hears go_cheap
    await page.goto('/app/#center');
    await expect(page.locator('#needs li', { hasText: "Doug's Dental" })).toContainText('Past the first point of their cap');

    await page.goto(`/app/#c/${doug}`);
    await card.getByRole('button', { name: 'Remove' }).click();
    await expect(card).toContainText('Cap removed.');
    await card.getByRole('button', { name: 'Undo' }).click();
    await expect(card).toContainText('At $160.00');
    await expect.poll(async () => (await capOf(request)).decision).toBe('go_cheap');

    await card.getByRole('button', { name: 'Remove' }).click();
    await expect(card).toContainText('Cap removed.');
    await expect.poll(async () => (await capOf(request)).decision).toBe('ok');
    await expect(page.locator('.switch-ev').first()).toContainText('Back under the cap');
  });

  test('See what Doug sees: his month and his bill, never the cost', async ({ page }) => {
    await page.goto(`/app/#c/${doug}`);
    await page.getByRole('button', { name: 'See what Doug sees' }).click();
    const phone = page.locator('.phone');
    await expect(phone).toContainText(`Hi Doug, here's your ${monthLong()}`);
    await expect(phone).toContainText('calls answered');
    await expect(phone).toContainText('$149.00');
    await expect(phone).not.toContainText('$190');
    await expect(phone).not.toContainText('$41');
    await phone.getByRole('button', { name: /Appointments booked/ }).click();
    await expect(phone.locator('#r-booked li').first()).toContainText('Booked');
  });

  test('a link works with no login, and stops the moment it is revoked', async ({ page, context }) => {
    await page.goto(`/app/#c/${doug}`);
    const link = page.locator('#link');
    await link.getByRole('button', { name: 'Make a link' }).click();
    const url = await link.locator('code').textContent();
    expect(url).toMatch(/\/p\/#[A-Za-z0-9_-]{32,}$/);

    // a stranger's browser: no admin key anywhere
    const buyer = await context.browser()!.newContext();
    const page2 = await buyer.newPage();
    const responses: string[] = [];
    page2.on('response', async (r) => r.url().includes('/api/v1/buyer') && responses.push(await r.text()));
    await page2.goto(url!);
    await expect(page2.locator('.phone')).toContainText("Hi Doug, here's your");
    expect(responses.join('')).not.toMatch(/cost|margin|provider|price/i);

    await link.getByRole('button', { name: 'Revoke' }).click();
    // the click only sends it: wait for the card to say it is done
    await expect(link).toContainText('No link yet.');
    await page2.reload();
    await expect(page2.locator('.phone')).toContainText('This link has stopped working');
    await buyer.close();
  });

  test('the menu opens Levers, Caps and Buyer page, with nothing marked coming', async ({ page }) => {
    await page.goto('/app/#center');
    await page.locator('#menuBtn').click();
    await expect(page.locator('#menu')).not.toContainText('Coming');
    await page.locator('#menu').getByRole('button', { name: 'Levers' }).click();
    await expect(page.getByRole('dialog')).toContainText('What Meter may change');
    await page.keyboard.press('Escape');
    await page.locator('#menuBtn').click();
    await page.locator('#menu').getByRole('button', { name: 'Caps' }).click();
    await expect(page.getByRole('dialog')).toContainText('Your app asks Meter before each new piece of work');
    await page.keyboard.press('Escape');
    await page.locator('#menuBtn').click();
    await page.locator('#menu').getByRole('button', { name: 'Buyer page' }).click();
    await expect(page.getByRole('dialog')).toContainText('Cost, margin and providers never reach it');
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the page Doug sees fits a phone, with nothing to scroll sideways', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('meter-demo-v1'));
    await page.goto('/demo/#see/doug');
    await expect(page.locator('.phone')).toContainText('Hi Doug');
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(scroll).toBeLessThanOrEqual(client);
    await page.locator('.phone').getByRole('button', { name: /calls answered/ }).click();
    await expect(page.locator('#r-all li').first()).toBeVisible();
  });
});

test.describe('the demo', () => {
  const fresh = async (page: Page) => {
    await page.addInitScript(() => localStorage.removeItem('meter-demo-v1'));
  };

  test('Use a cheaper model asks first, then Undo puts it back', async ({ page }) => {
    await fresh(page);
    await page.goto('/demo/#center');
    const row = page.locator('#needs li', { hasText: "Doug's Dental" });
    await row.getByRole('button', { name: 'Use a cheaper model' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText("Put Doug's Dental on a cheaper model?");
    await expect(dialog).toContainText('A call already going finishes');
    await dialog.getByRole('button', { name: 'Use a cheaper model' }).click();
    await expect(row.locator('.pulled')).toContainText("Doug's Dental's new calls use the cheaper model.");
    await row.locator('.pulled').getByRole('button', { name: 'Undo' }).click();
    await expect(row.locator('.pulled')).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Use a cheaper model' })).toBeVisible();
  });

  test('Re-read weekly is one click, with Undo', async ({ page }) => {
    await fresh(page);
    await page.goto('/demo/#center');
    const setup = page.locator('#needs li[data-kind="setup"]').first();
    const name = (await setup.locator('h3').textContent())!;
    await setup.getByRole('button', { name: 'Re-read weekly' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const done = page.locator('#needs li.done', { hasText: name });
    await expect(done).toContainText(`${name}'s site is re-read weekly now.`);
    await done.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('#needs li[data-kind="setup"]', { hasText: name }).getByRole('button', { name: 'Re-read weekly' })).toBeVisible();
  });

  test("a cap and See what Doug sees work with no server", async ({ page }) => {
    await fresh(page);
    await page.goto('/demo/#c/doug');
    await page.locator('#cap').getByRole('button', { name: 'Set a cap' }).click();
    await page.getByRole('dialog').getByLabel(/cheaper model at/).fill('160');
    await page.getByRole('dialog').getByLabel(/Past this/).fill('200');
    await page.getByRole('dialog').getByRole('button', { name: 'Save the cap' }).click();
    await expect(page.locator('#cap')).toContainText('Reached this month');
    await page.getByRole('button', { name: 'See what Doug sees' }).click();
    await expect(page.locator('.phone')).toContainText(`Hi Doug, here's your ${monthLong()}`);
    await expect(page.locator('.phone')).not.toContainText('$190');
  });
});

