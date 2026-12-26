import { expect, test, type Page } from '@playwright/test';

// A place named in a sentence is a link that lands on it. Run on /demo/, which
// keeps its data in the browser.

const doug = (page: Page) => page.locator('#needs li', { hasText: "Doug's Dental" });

async function dougsId(page: Page) {
  await page.goto('/demo/#center');
  return (await doug(page).getAttribute('data-need'))!;
}

test('the price behind a cost opens its row on Prices', async ({ page }) => {
  const id = await dougsId(page);
  await page.goto(`/demo/#c/${id}`);
  await page.locator('.call-row').first().click();
  await page.locator('.more:not([hidden]) a.textlink').click();
  await expect(page).toHaveURL(/#prices\/.+$/);
  const row = page.locator('.price-row:has(details[open])');
  await expect(row).toHaveCount(1);
  await expect(row.locator('summary')).toBeFocused();
  await expect(row).toBeInViewport();
});

test("a sentence about a cap lands on the customer's cap card", async ({ page }) => {
  const id = await dougsId(page);
  await page.goto(`/demo/#c/${id}`);
  await page.getByRole('button', { name: 'Set a cap' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/cheaper model at/).fill('160');
  await dialog.getByLabel(/Past this/).fill('200');
  await dialog.getByRole('button', { name: 'Save the cap' }).click();

  await page.goto('/demo/#center');
  await doug(page).getByRole('link', { name: 'the first point of their cap' }).click();
  await expect(page).toHaveURL(new RegExp(`#c/${id}/cap$`));
  await expect(page.locator('#cap')).toBeFocused();
  await expect(page.locator('#cap')).toBeInViewport();
});

test('a new plan in Needs you lands on the plan', async ({ page }) => {
  await page.goto('/demo/#center');
  await doug(page).getByRole('button', { name: 'Move to Reception Plus' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Move to Reception Plus' }).click();
  await doug(page).getByRole('link', { name: 'Reception Plus' }).click();
  await expect(page.locator('#plan')).toBeFocused();
});

test('a link inside a dialog closes it and lands', async ({ page }) => {
  await page.goto('/demo/#center');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Caps' }).click();
  await page.getByRole('dialog').getByRole('link', { name: "a customer's page" }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Find a customer' })).toBeFocused();
});

test('"Your name" on the preview opens where the name is set', async ({ page }) => {
  const id = await dougsId(page);
  await page.goto(`/demo/#see/${id}`);
  await page.getByRole('link', { name: 'Your name' }).click();
  await expect(page.getByRole('dialog', { name: 'Buyer page' })).toBeVisible();
});

// Fails when a link names a spot whose element is not on the screen.
test('every spot a cost or a screen links to is there', async ({ page }) => {
  const id = await dougsId(page);
  await page.goto(`/demo/#c/${id}`);
  await expect(page.locator('.call-row').first()).toBeVisible();
  const prices = await page.locator('.more a.textlink').evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href')!))]);
  expect(prices.length).toBeGreaterThan(0);
  for (const href of prices) {
    await page.goto(`/demo/${href}`);
    await expect(page.locator(`[id="price-${decodeURIComponent(href.split('/')[1])}"] summary`), href).toBeFocused();
  }
  for (const [hash, element] of [[`c/${id}/cap`, '#cap'], [`c/${id}/plan`, '#plan'], ['center/find', '#q']]) {
    await page.goto(`/demo/#${hash}`);
    await expect(page.locator(element), hash).toBeFocused();
  }
});
