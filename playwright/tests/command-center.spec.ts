import { expect, test } from '@playwright/test';
import { needOf, signedIn } from './auth';

// Runs on the seeded demo: Doug's Dental is on Reception, pays $149 and his calls
// cost $190. These tests change Doug and put him back, so they run in order.
test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await signedIn(page);
});

const doug = (page: import('@playwright/test').Page) => page.locator('#needs li', { hasText: "Doug's Dental" });

test("Doug's Dental shows his loss first in Needs you", async ({ page }) => {
  await page.goto('/app/#center');
  const row = page.locator('#needs li.need').first();
  await expect(row).toContainText("Doug's Dental");
  await expect(row).toHaveClass(/pulse/);
  await expect(row.locator('.amt')).toHaveText(/−\$41/);
  await expect(page.locator('#agents')).toContainText('Patch');
  await expect(page.locator('#keepOdo')).toHaveAttribute('aria-label', /You keep \$/);
});

test('leave it for now folds into a line, and Undo brings it back, through the API', async ({ page, request }) => {
  await page.goto('/app/#center');
  await doug(page).getByRole('button', { name: 'Leave it for now' }).click();
  await expect(doug(page)).toContainText("Left Doug's Dental for now");
  expect((await needOf(request, "Doug's Dental")).dismissalId).not.toBeNull();

  await page.reload();
  await expect(doug(page)).toContainText("Left Doug's Dental for now");
  await doug(page).getByRole('button', { name: 'Undo' }).click();
  await expect(doug(page).getByRole('button', { name: 'Move to Reception Plus' })).toBeVisible();
  expect((await needOf(request, "Doug's Dental")).dismissalId).toBeNull();
});

test('a plan change asks first, then Undo cancels it, through the API', async ({ page, request }) => {
  await page.goto('/app/#center');
  await doug(page).getByRole('button', { name: 'Move to Reception Plus' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText("Doug's Dental will see this");
  await dialog.getByRole('button', { name: 'Not now' }).click();
  expect((await needOf(request, "Doug's Dental")).nextPlan).toBeNull();

  await doug(page).getByRole('button', { name: 'Move to Reception Plus' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Move to Reception Plus' }).click();
  await expect(doug(page)).toContainText('moves to Reception Plus from their next period');
  expect((await needOf(request, "Doug's Dental")).nextPlan).toMatchObject({ tier: 'PLUS' });

  await doug(page).getByRole('button', { name: 'Undo' }).click();
  await expect(doug(page).getByRole('button', { name: 'Move to Reception Plus' })).toBeVisible();
  expect((await needOf(request, "Doug's Dental")).nextPlan).toBeNull();
});

test("search opens a customer's timeline with cost lines", async ({ page }) => {
  await page.goto('/app/#center');
  await page.getByRole('combobox', { name: 'Find a customer' }).fill('doug');
  await expect(page.getByRole('option', { name: /Doug's Dental/ })).toBeVisible();
  await page.getByRole('combobox', { name: 'Find a customer' }).press('Enter');
  await expect(page.getByRole('heading', { name: "Doug's Dental", exact: true })).toBeVisible();
  await expect(page.locator('.cust-sum')).toContainText('Pays');
  // the latest event that has cost lines (an app may send events without)
  const first = page.locator('.call', { has: page.locator('.more li') }).first().locator('.call-row');
  await first.click();
  const lines = page.locator('.call .more:visible li');
  await expect(lines.first()).toBeVisible();
  expect(await lines.count()).toBeGreaterThanOrEqual(1);
  await expect(page.locator('.call .more:visible')).toContainText('Provider prices as of');
  await expect(page.locator('.numbers-only')).toContainText('What was said is never stored');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the command center panels do not overlap', async ({ page }) => {
    await page.goto('/app/#center');
    await expect(page.locator('#needs li').first()).toBeVisible();
    const boxes = await page.evaluate(() =>
      ['#top', 'section.meter', '.receipt', '.work > section:first-child', '.work > section:last-child']
        .map((s) => document.querySelector(s)!.getBoundingClientRect())
        .map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
    );
    for (const b of boxes) expect(b.x + b.w).toBeLessThanOrEqual(390 + 0.5);
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `panels ${i} and ${j} overlap`).toBe(false);
      }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
