import { expect, test, type Page } from '@playwright/test';
import { adminKey, signedIn } from './auth';

const today = new Date().toISOString().slice(0, 10);
const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Import prices' });
const rowOf = (page: Page, item: string) => page.locator(`[id="price-${item}"]`);

async function review(page: Page, rows: unknown) {
  if (!(await dialogOf(page).count())) await page.getByRole('button', { name: 'Import prices' }).click();
  await dialogOf(page).getByLabel('Paste a price list (JSON)').fill(typeof rows === 'string' ? rows : JSON.stringify(rows));
  await dialogOf(page).getByRole('button', { name: 'Review' }).click();
}

test.describe('in the demo', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/demo/#prices');
    await expect(rowOf(page, 'telephony')).toBeVisible();
  });

  test('a good import adds a dated price, keeps the old ones, and Reset clears it', async ({ page }) => {
    await review(page, [{ item: 'telephony', unit: 'minute', price: 0.011, since: today, source: 'https://example.com/pricing' }]);
    const dialog = dialogOf(page);
    await expect(dialog.locator('tbody tr')).toContainText('$0.013 → $0.011');
    await expect(dialog.getByRole('link', { name: 'source' })).toHaveAttribute('href', 'https://example.com/pricing');
    await dialog.getByRole('button', { name: 'Save 1 price' }).click();
    await expect(dialog).toHaveCount(0);
    const row = rowOf(page, 'telephony');
    await expect(row.locator('summary')).toContainText('$0.011');
    await row.locator('summary').click();
    await expect(row.locator('.body2')).toContainText('$0.013');
    await expect(row.locator('.body2')).toContainText('$0.014');

    await page.getByRole('button', { name: 'Reset' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Reset' }).click();
    await page.goto('/demo/#prices');
    await expect(rowOf(page, 'telephony').locator('summary')).toContainText('$0.013');
  });

  test('what was already counted keeps its price', async ({ page }) => {
    await page.goto('/demo/#center');
    const cost = page.locator('#f-cost');
    await expect(cost).not.toHaveText('$0');
    const before = await cost.textContent();
    await page.goto('/demo/#prices');
    await review(page, [{ item: 'voice_model', unit: 'minute', price: 1, since: '2020-01-01' }]);
    await expect(dialogOf(page)).toContainText('Dated before today. Usage already counted keeps its old price.');
    await dialogOf(page).getByRole('button', { name: 'Save 1 price' }).click();
    await page.goto('/demo/#center');
    await expect(cost).toHaveText(before!);
  });

  test('an unknown item is refused, a big jump and a past date are pointed out', async ({ page }) => {
    await review(page, [
      { item: 'telepathy', unit: 'minute', price: 1, since: today },
      { item: 'telephony', unit: 'minute', price: 0.05, since: '2020-01-01' },
      { item: 'sandbox', unit: 'hour', price: 1, since: today },
      { item: 'doc_search', unit: 'chat', price: 0.005, since: '2999-01-01' },
    ]);
    const dialog = dialogOf(page);
    const refused = dialog.getByRole('list', { name: 'Not imported' });
    await expect(refused).toContainText("telepathy: None of your events use this item");
    await expect(refused).toContainText('sandbox: This is per hour, but your price is per minute');
    await expect(refused).toContainText('doc_search: The date is more than 12 months away');
    await expect(dialog.locator('tbody tr')).toHaveCount(1);
    await expect(dialog.locator('tbody tr')).toContainText("3.8 times today's price. Is the unit right?");
    await expect(dialog.locator('tbody tr')).toContainText('Dated before today');
  });

  test('text that is not JSON is refused and stays', async ({ page }) => {
    await review(page, '[{"item": "telephony",');
    await expect(dialogOf(page).getByRole('alert')).toContainText("This isn't valid JSON");
    await expect(dialogOf(page).getByLabel('Paste a price list (JSON)')).toHaveValue('[{"item": "telephony",');
  });

  test('the copied prompt names every current item', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const items = await page.locator('.price-row').evaluateAll((rows) => rows.map((r) => r.id.slice('price-'.length)));
    expect(items.length).toBeGreaterThan(5);
    await page.getByRole('button', { name: 'Copy agent prompt' }).click();
    await expect(page.locator('.toast.on')).toHaveText('Prompt copied');
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    for (const item of items) expect(prompt).toContain(`- ${item}: dollars per `);
    expect(prompt).toContain('"source"');
    expect(prompt).toContain(`use today: ${today}`);
  });
});

// Against a real Meter. An agent and an item of its own, so it can run again.
test.describe('in the console', () => {
  const run = Date.now().toString(36);
  const item = `model_${run}`;
  const admin = { 'x-admin-key': adminKey };

  test('the add-customer line costs at the price just imported', async ({ page, request }) => {
    const post = async (path: string, data: object, headers: Record<string, string> = admin) => {
      const res = await request.post(`/api/v1${path}`, { headers, data });
      expect(res.status(), `${path}: ${await res.text()}`).toBeLessThan(300);
      return (await res.json()).data;
    };
    const agent = await post('/admin/agents', { slug: `priced-${run}`, name: `Priced ${run}`, kind: 'voice' });
    await post(`/admin/agents/${agent.id}/plans`, { tier: 'BASIC', name: 'Basic', baseFee: 100, includedUnits: 0, overageRate: 0 });
    await post('/admin/prices', { item, unit: 'minute', unitPrice: 0.01, effectiveFrom: '2020-01-01T00:00:00.000Z' });
    const customer = await post('/admin/customers', { name: `First ${run}`, plan: 'BASIC', agentId: agent.id });
    await post('/usage', { event_id: `ev-${run}`, eventType: 'COMPUTE', units: 10, cost_lines: [{ item, units: 10 }] }, { 'x-api-key': customer.apiKey });

    await signedIn(page);
    const line = async () => {
      await page.getByRole('button', { name: 'Add a customer' }).click();
      const dialog = page.getByRole('dialog', { name: 'Add a customer' });
      await dialog.getByRole('radio', { name: `Priced ${run}` }).check({ force: true });
      await dialog.getByLabel('They pay a month, in dollars').fill('100');
      return dialog;
    };
    await page.goto('/app/#prices');
    let dialog = await line();
    // 700 minutes at $0.01
    await expect(dialog.locator('.say')).toContainText('it costs you $7,');
    await expect(dialog.locator('.say')).not.toContainText(/example/i);
    await dialog.getByRole('button', { name: 'Not now' }).click();

    await review(page, [{ item, unit: 'minute', price: 0.02, since: today }]);
    await dialogOf(page).getByRole('button', { name: 'Save 1 price' }).click();
    await expect(rowOf(page, item).locator('summary')).toContainText('$0.02');
    await rowOf(page, item).locator('summary').click();
    await expect(rowOf(page, item).locator('.body2')).toContainText('$0.01');

    dialog = await line();
    await expect(dialog.locator('.say')).toContainText('it costs you $14,');
  });
});
