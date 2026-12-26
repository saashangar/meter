import { expect, test } from '@playwright/test';

// The public page: prerendered, then live.

test('the landing works without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Know which customer is costing you money.');
  await expect(page.getByRole('heading', { name: 'Go find your Doug.' })).toBeVisible();
  await expect(page.locator('.receipt .sum')).toContainText('−$41');
  await context.close();
});

test('the landing calculator answers, and the demo is one click away', async ({ page }) => {
  await page.goto('/');
  const keep = page.locator('#odo');
  await expect(keep).toHaveAttribute('aria-label', /You keep \$2,720 every month/);
  await page.getByRole('radio', { name: 'Coding' }).click();
  await expect(keep).not.toHaveAttribute('aria-label', /\$2,720/);
  await expect(page.locator('#edge')).toContainText('runs a month');
  await page.getByRole('link', { name: 'Try the demo' }).first().click();
  await expect(page).toHaveURL(/\/demo\/#center$/);
  await expect(page.locator('#needs li').first()).toContainText("Doug's Dental");
});

test('the pay choices are cards like the agent choices, and as wide as their row', async ({ page }) => {
  await page.goto('/app/#calc');
  const agent = page.locator('.kind[aria-checked="false"]').first();
  const chip = page.locator('.pick.hows label:has(input:not(:checked))').first();
  const card = await agent.evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect(chip).toHaveCSS('background-color', card);
  await expect(chip).not.toHaveCSS('box-shadow', 'none');
  const agents = (await page.locator('.kinds').boundingBox())!;
  const pays = (await page.locator('.pick.hows').boundingBox())!;
  expect([pays.x, pays.width]).toEqual([agents.x, agents.width]);
  expect(pays.y).toBeGreaterThan(agents.y + agents.height);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the landing fits the screen', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
