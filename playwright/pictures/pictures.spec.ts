import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// Every picture of Meter is taken from the real demo, so after a UI change
// `pnpm shots` brings them all up to date. The link-preview image goes into
// the dashboard's public folder (rebuild to ship it); the rest into
// pictures/out for docs and review.

const out = (name: string) => fileURLToPath(new URL(`out/${name}`, import.meta.url));
const og = fileURLToPath(new URL('../../dashboard/public/og.png', import.meta.url));
const doug = (page: Page) => page.locator('#needs li', { hasText: "Doug's Dental" });

async function demo(page: Page) {
  await page.goto('/demo/#center');
  await expect(doug(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

test('link preview: Doug on top of Needs you', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 630 });
  await demo(page);
  await page.evaluate(() => {
    const top = document.querySelector('.work')!.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top - 36);
  });
  await page.screenshot({ path: og });
});

test('the losing customer, and the one-click fix with Undo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await demo(page);
  await doug(page).screenshot({ path: out('card-1-losing.png') });
  await doug(page).getByRole('button', { name: /^Move to / }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Move to / }).click();
  await expect(doug(page).getByRole('button', { name: 'Undo' })).toBeVisible();
  await doug(page).screenshot({ path: out('card-2-fixed.png') });
});

for (const [name, width, height] of [['1440', 1440, 1000], ['390', 390, 844]] as const) {
  test(`whole pages at ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: out(`landing-${name}.png`), fullPage: true });
    await demo(page);
    await page.screenshot({ path: out(`demo-${name}.png`), fullPage: true });
  });
}

// the brake: Doug with a cap, and the page Doug sees
for (const [name, width, height] of [['1440', 1440, 1000], ['390', 390, 844]] as const) {
  test(`Doug's cap and what he sees at ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => localStorage.removeItem('meter-demo-v1'));
    await page.goto('/demo/#c/doug');
    await page.locator('#cap').getByRole('button', { name: 'Set a cap' }).click();
    await page.getByRole('dialog').getByLabel(/cheaper model at/).fill('160');
    await page.getByRole('dialog').getByLabel(/Past this/).fill('200');
    await page.getByRole('dialog').getByRole('button', { name: 'Save the cap' }).click();
    await expect(page.locator('#cap')).toContainText('Reached this month');
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: out(`doug-cap-${name}.png`) });
    await page.locator('.care').screenshot({ path: out(`doug-cap-card-${name}.png`) });
    await page.getByRole('button', { name: 'See what Doug sees' }).click();
    await expect(page.locator('.phone')).toContainText('Hi Doug');
    await page.screenshot({ path: out(`doug-sees-${name}.png`), fullPage: true });
  });
}
