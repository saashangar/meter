import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { adminKey, signedIn } from './auth';

// The forecast card, in the demo and in the console. The model only warns
// with days of the month behind it and time left to warn, so each test pins
// the browser's clock to a day that has both: the 14th of this month for the
// demo, the 10th of last month for the console (whose days are placed there).

const H = { 'x-admin-key': adminKey };
const pin = (page: Page, at: Date) => page.clock.setFixedTime(at);
const now = new Date();
const year = now.getUTCFullYear();
const lastMonth = now.getUTCMonth() - 1;
const card = (page: Page, name: string | RegExp) => page.locator('#needs li.need.ahead', { hasText: name });

test.describe('in the demo', () => {
  test.beforeEach(async ({ page }) => {
    await pin(page, new Date(Date.UTC(year, now.getUTCMonth(), 14, 12)));
    await page.goto('/demo/#center');
    await expect(page.locator('#needs li', { hasText: "Doug's Dental" })).toBeVisible();
  });

  test('a forecast arrives, marked as a prediction from synthetic data', async ({ page }) => {
    await expect(page.locator('#needs li.need.ahead')).toHaveCount(0);
    await page.getByRole('button', { name: 'Demo: a forecast arrives' }).click();
    const rina = card(page, "Rina's Boutique");
    await expect(rina).toBeVisible();
    await expect(rina.locator('h3')).toHaveText(/^Rina's Boutique will cost you \$\d[\d,]* by month end$/);
    await expect(rina.locator('.chip.guess')).toHaveText('Prediction');
    await expect(rina).toContainText('They pay $99');
    await expect(rina).toContainText('Nothing has been lost yet.');
    await expect(rina).toContainText('trained on synthetic customers');
    await expect(rina).toContainText('Not counted in You keep');
    await expect(rina.getByRole('img')).toHaveAttribute('aria-label', /heading for \$/);
    // first in Needs you, and the demo button is spent
    await expect(page.locator('#needs li').first()).toContainText("Rina's Boutique will cost you");
    await expect(page.getByRole('button', { name: 'Demo: a forecast arrives' })).toBeDisabled();
  });

  test('Cap asks first, sets the cap, and Undo takes it off', async ({ page }) => {
    await page.getByRole('button', { name: 'Demo: a forecast arrives' }).click();
    await card(page, "Rina's Boutique").getByRole('button', { name: 'Cap at $99' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Cap Rina\'s Boutique at $99?');
    await expect(dialog).toContainText('may notice');
    await dialog.getByRole('button', { name: 'Cap at $99' }).click();
    const line = page.locator('#needs li.need.done', { hasText: "Rina's Boutique is capped at $99" });
    await expect(line).toBeVisible();
    await expect(card(page, "Rina's Boutique")).toHaveCount(0);
    await line.getByRole('button', { name: 'Undo' }).click();
    await expect(card(page, "Rina's Boutique")).toBeVisible();
  });

  test('Tell me watches without asking, and Undo stops watching', async ({ page }) => {
    await page.getByRole('button', { name: 'Demo: a forecast arrives' }).click();
    await card(page, "Rina's Boutique").getByRole('button', { name: 'Tell me if they pass $99' }).click();
    const line = page.locator('#needs li.need.done', { hasText: "Meter will tell you if Rina's Boutique passes $99" });
    await expect(line).toBeVisible();
    await line.getByRole('button', { name: 'Undo' }).click();
    await expect(card(page, "Rina's Boutique")).toBeVisible();
  });
});

/** A chatbot customer on a flat $45 plan whose costs climb through the first 9 days of last month. */
async function climbingCustomer(request: APIRequestContext) {
  const tag = `fc${Date.now().toString(36)}`;
  const post = async (path: string, data: object, headers = H) => {
    const res = await request.post(`/api/v1${path}`, { headers, data });
    expect(res.status(), await res.text()).toBe(201);
    return (await res.json()).data;
  };
  const agent = await post('/admin/agents', { slug: tag, name: 'Forecast test bot', kind: 'chatbot' });
  await post(`/admin/agents/${agent.id}/plans`, { tier: 'FLAT', name: 'Flat', baseFee: 45, includedUnits: 0, overageRate: 0 });
  const name = `Climbing Café ${tag}`;
  const customer = await post('/admin/customers', { name, plan: 'FLAT', agentId: agent.id });
  for (let d = 1; d <= 9; d++) {
    await post(
      '/usage',
      {
        event_id: `${tag}-${d}`,
        eventType: 'API_CALL',
        units: 1,
        timestamp: new Date(Date.UTC(year, lastMonth, d, 12)).toISOString(),
        cost_lines: [{ item: 'chat_model', units: 1, amount: Math.round((1.5 + 0.675 * (d - 1)) * 100) / 100 }],
      },
      { 'x-api-key': customer.apiKey },
    );
  }
  return { id: customer.id as string, name };
}

test.describe('in the console', () => {
  test('the forecast card appears, Cap sets the cap through the API, and Undo removes it', async ({ page, request }) => {
    const c = await climbingCustomer(request);
    await signedIn(page);
    await pin(page, new Date(Date.UTC(year, lastMonth, 10, 12)));
    await page.goto('/app/#center');
    const row = card(page, c.name);
    await expect(row).toBeVisible();
    await expect(row.locator('.chip.guess')).toHaveText('Prediction');
    await expect(row).toContainText('They pay $45');
    await row.getByRole('button', { name: 'Cap at $45' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cap at $45' }).click();
    const line = page.locator('#needs li.need.done', { hasText: `${c.name} is capped at $45` });
    await expect(line).toBeVisible();
    const cap = async () => (await (await request.get(`/api/v1/admin/customers/${c.id}/cap`, { headers: H })).json()).data.cap;
    expect(await cap()).toMatchObject({ measure: 'money', limit: 45, goCheapFrom: 45, handOffFrom: 67.5 });
    await line.getByRole('button', { name: 'Undo' }).click();
    await expect(row).toBeVisible();
    expect(await cap()).toBeUndefined();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the forecast card fits', async ({ page }) => {
    await pin(page, new Date(Date.UTC(year, now.getUTCMonth(), 14, 12)));
    await page.goto('/demo/#center');
    await page.getByRole('button', { name: 'Demo: a forecast arrives' }).click();
    const rina = card(page, "Rina's Boutique");
    await expect(rina).toBeVisible();
    const box = (await rina.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
