import { expect, test } from '@playwright/test';
import { needOf, signedIn } from './auth';

// Runs on the seeded demo: Koval Logistics is on a flat coding plan and loses
// money every month. These tests change Koval and put it back, so they run in order.
test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await signedIn(page);
});

const koval = (page: import('@playwright/test').Page) => page.locator('#needs li', { hasText: 'Koval Logistics' });

test('Koval Logistics shows its loss first in Needs you', async ({ page }) => {
  await page.goto('/#center');
  const row = page.locator('#needs li.need').first();
  await expect(row).toContainText('Koval Logistics');
  await expect(row).toHaveClass(/pulse/);
  await expect(row.locator('.amt')).toHaveText(/−\$133/);
  await expect(page.locator('#agents')).toContainText('Patch');
  await expect(page.locator('#keepOdo')).toHaveAttribute('aria-label', /You keep \$/);
});

test('leave it for now folds into a line, and Undo brings it back, through the API', async ({ page, request }) => {
  await page.goto('/#center');
  await koval(page).getByRole('button', { name: 'Leave it for now' }).click();
  await expect(koval(page)).toContainText('Left Koval Logistics for now');
  expect((await needOf(request, 'Koval Logistics')).dismissalId).not.toBeNull();

  await page.reload();
  await expect(koval(page)).toContainText('Left Koval Logistics for now');
  await koval(page).getByRole('button', { name: 'Undo' }).click();
  await expect(koval(page).getByRole('button', { name: 'Move to Scale' })).toBeVisible();
  expect((await needOf(request, 'Koval Logistics')).dismissalId).toBeNull();
});

test('a plan change asks first, then Undo cancels it, through the API', async ({ page, request }) => {
  await page.goto('/#center');
  await koval(page).getByRole('button', { name: 'Move to Scale' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Koval Logistics will see this');
  await dialog.getByRole('button', { name: 'Not now' }).click();
  expect((await needOf(request, 'Koval Logistics')).nextPlan).toBeNull();

  await koval(page).getByRole('button', { name: 'Move to Scale' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Move to Scale' }).click();
  await expect(koval(page)).toContainText('moves to Scale from their next period');
  expect((await needOf(request, 'Koval Logistics')).nextPlan).toMatchObject({ tier: 'SCALE' });

  await koval(page).getByRole('button', { name: 'Undo' }).click();
  await expect(koval(page).getByRole('button', { name: 'Move to Scale' })).toBeVisible();
  expect((await needOf(request, 'Koval Logistics')).nextPlan).toBeNull();
});

test("search opens a customer's timeline with cost lines", async ({ page }) => {
  await page.goto('/#center');
  await page.getByRole('combobox', { name: 'Find a customer' }).fill('doug');
  await expect(page.getByRole('option', { name: /Doug's Dental/ })).toBeVisible();
  await page.getByRole('combobox', { name: 'Find a customer' }).press('Enter');
  await expect(page.getByRole('heading', { name: "Doug's Dental" })).toBeVisible();
  await expect(page.locator('.cust-sum')).toContainText('Pays');
  const first = page.locator('.call-row').first();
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
    await page.goto('/#center');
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
