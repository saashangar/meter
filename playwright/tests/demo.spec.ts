import { expect, test, type Page } from '@playwright/test';

// The demo at /demo/ runs on a store in the browser: no server, no sign in.
// Every test starts with fresh storage, so each one sees the seeded demo.

const doug = (page: Page) => page.locator('#needs li', { hasText: "Doug's Dental" });

/** Opens the demo and records every request it makes to the API. */
async function openDemo(page: Page) {
  const api: string[] = [];
  page.on('request', (r) => new URL(r.url()).pathname.startsWith('/api') && api.push(r.url()));
  await page.goto('/demo/#center');
  await expect(doug(page)).toBeVisible();
  return api;
}

test('the demo loads with no calls to the API, Doug on top', async ({ page }) => {
  const api = await openDemo(page);
  const first = page.locator('#needs li').first();
  await expect(first).toContainText("Doug's Dental");
  await expect(first.locator('.amt')).toHaveText(/−\$41/);
  await expect(first).toContainText('They pay $149.00 and their calls have cost you $190.00');
  await expect(page.locator('.demo-tag')).toContainText('Demo data');
  // a new customer walks in after a few seconds
  await expect(page.locator('.toast.on')).toContainText('just made their first call', { timeout: 15_000 });
  await page.getByRole('combobox', { name: 'Find a customer' }).fill('doug');
  await page.getByRole('combobox', { name: 'Find a customer' }).press('Enter');
  await expect(page.getByRole('heading', { name: "Doug's Dental", exact: true })).toBeVisible();
  await expect(page.locator('.cust-sum')).toContainText('Pays');
  expect(api).toEqual([]);
});

test('Leave it for now and Undo work offline', async ({ page, context }) => {
  await openDemo(page);
  await context.setOffline(true);
  await doug(page).getByRole('button', { name: 'Leave it for now' }).click();
  await expect(doug(page)).toContainText("Left Doug's Dental for now");
  await doug(page).getByRole('button', { name: 'Undo' }).click();
  await expect(doug(page).getByRole('button', { name: 'Move to Reception Plus' })).toBeVisible();
  await context.setOffline(false);
});

test('a change survives a reload', async ({ page }) => {
  await openDemo(page);
  await doug(page).getByRole('button', { name: 'Move to Reception Plus' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Move to Reception Plus' }).click();
  await expect(doug(page)).toContainText('moves to Reception Plus from their next period');
  await page.reload();
  await expect(doug(page)).toContainText('moves to Reception Plus from their next period');
});

test('Reset asks first, then restores the seed', async ({ page }) => {
  await openDemo(page);
  await doug(page).getByRole('button', { name: 'Leave it for now' }).click();
  await expect(doug(page)).toContainText("Left Doug's Dental for now");

  await page.getByRole('button', { name: 'Reset' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Start the demo over?');
  await dialog.getByRole('button', { name: 'Keep my changes' }).click();
  await expect(dialog).toBeHidden();
  await expect(doug(page)).toContainText("Left Doug's Dental for now");

  await page.getByRole('button', { name: 'Reset' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset' }).click();
  await expect(doug(page).getByRole('button', { name: 'Move to Reception Plus' })).toBeVisible();
  await page.reload();
  await expect(doug(page).getByRole('button', { name: 'Leave it for now' })).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the demo panels do not overlap', async ({ page }) => {
    await openDemo(page);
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
