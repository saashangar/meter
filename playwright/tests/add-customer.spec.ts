import { expect, test, type Page } from '@playwright/test';
import { adminKey, signedIn } from './auth';

const run = Date.now().toString(36);
const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Add a customer' });
const search = (page: Page) => page.getByRole('combobox', { name: 'Find a customer' });

async function open(page: Page) {
  await page.getByRole('button', { name: 'Add a customer' }).click();
  await expect(dialogOf(page).locator('input[name="agent"]:checked')).toHaveCount(1);
  return dialogOf(page);
}

async function add(page: Page, name: string, monthly: string, cap?: string) {
  const dialog = await open(page);
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('They pay a month, in dollars').fill(monthly);
  if (cap) await dialog.getByLabel(/Cap, a month/).fill(cap);
  await dialog.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function findable(page: Page, name: string) {
  await search(page).fill(name);
  await expect(page.locator('#results li', { hasText: name })).toBeVisible();
}

test.describe('the console', () => {
  test.beforeEach(async ({ page }) => {
    await signedIn(page);
    await page.goto('/app/#center');
  });

  test('a new customer is on their page, with their key, and in search', async ({ page }) => {
    const name = `Harbor ${run}`;
    await add(page, name, '199');
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#c\/[0-9a-f-]{36}$/);
    await expect(page.locator('.cust-sum')).toContainText('$199.00');
    await expect(page.locator('#key .linkrow code')).not.toBeEmpty();
    await findable(page, name);
    // the key is shown once
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page.locator('#key')).toHaveCount(0);
  });

  test('a cap typed here is on their page', async ({ page, request }) => {
    await add(page, `Capped ${run}`, '149', '120');
    await expect(page.locator('#cap')).toContainText('At $96.00, new');
    await expect(page.locator('#cap')).toContainText('At $120.00,');
    const id = page.url().split('#c/')[1];
    const res = await request.get(`/api/v1/admin/customers/${id}/cap`, { headers: { 'x-admin-key': adminKey } });
    expect((await res.json()).data.cap).toMatchObject({ limit: 120, goCheapFrom: 96, handOffFrom: 120 });
  });

  test('a bad amount is refused and what was typed stays', async ({ page }) => {
    const dialog = await open(page);
    await dialog.getByLabel('Name').fill('Kept Co');
    await dialog.getByLabel('They pay a month, in dollars').fill('a lot');
    await dialog.getByRole('button', { name: 'Add customer' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Type what they pay you a month.');
    await expect(dialog.getByLabel('Name')).toHaveValue('Kept Co');
    await expect(dialog.getByLabel('They pay a month, in dollars')).toHaveValue('a lot');
    await expect(dialog.getByLabel('They pay a month, in dollars')).toBeFocused();
  });

  test('a save that fails keeps what was typed', async ({ page }) => {
    await page.route('**/api/v1/admin/customers', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
    const dialog = await open(page);
    await dialog.getByLabel('Name').fill('Kept Co');
    await dialog.getByLabel('They pay a month, in dollars').fill('50');
    await dialog.getByRole('button', { name: 'Add customer' }).click();
    await expect(dialog.getByRole('alert')).toHaveText("That didn't save. Try again.");
    await expect(dialog.getByLabel('Name')).toHaveValue('Kept Co');
  });
});

test('the demo adds to the browser, and Reset clears it', async ({ page }) => {
  const api: string[] = [];
  page.on('request', (r) => new URL(r.url()).pathname.startsWith('/api') && api.push(r.url()));
  await page.goto('/demo/#center');
  const name = 'Harbor Dental';
  const dialog = await open(page);
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByRole('radio', { name: 'As they go' }).check({ force: true });
  await dialog.getByLabel(/They pay for one/).fill('0.40');
  await expect(dialog.locator('.say')).toContainText('they pay');
  await dialog.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.locator('#plan')).toContainText('On Pay-as-you-go');
  await page.reload();
  await findable(page, name);

  await page.goto('/demo/#center');
  await page.getByRole('button', { name: 'Reset' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset' }).click();
  await search(page).fill(name);
  await expect(page.locator('#results')).toContainText('No customer by that name.');
  expect(api).toEqual([]);
});
