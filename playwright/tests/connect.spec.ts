import { expect, test } from '@playwright/test';

test('a new customer in the demo sends a test call and sees it land', async ({ page }) => {
  await page.goto('/demo/');
  await page.getByRole('button', { name: 'Add a customer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a customer' });
  await expect(dialog.locator('input[name="agent"]:checked')).toHaveCount(1);
  await dialog.getByLabel('Name').fill('Juniper Dental');
  await dialog.getByLabel('They pay a month, in dollars').fill('149');
  await dialog.getByRole('button', { name: 'Add customer' }).click();

  const card = page.locator('#key');
  const key = await card.locator('.linkrow code').innerText();
  await expect(card.locator('.curl')).toContainText('/api/v1/usage');
  await expect(card.locator('.curl')).toContainText(`x-api-key: ${key}`);
  await expect(card.getByRole('heading', { name: 'Waiting for the first call' })).toBeVisible();
  const cost = await page.locator('.cust-sum').innerText();

  await card.getByRole('button', { name: 'Send a test call' }).click();
  await expect(card.getByRole('heading', { name: 'It works' })).toBeVisible();
  await expect(card).toContainText('Test call received');
  await expect(page.locator('ol.tl .what')).toHaveText('Test event');
  // nothing is billed and nothing is cost
  expect(await page.locator('.cust-sum').innerText()).toBe(cost);

  await card.getByRole('button', { name: 'Go to the command center' }).click();
  await expect(page.locator('#feed')).toContainText('Test event for Juniper Dental');
});

test('signed out, the calculator and the sign-in page lead to the demo', async ({ page }) => {
  await page.goto('/app/#calc');
  await page.getByRole('link', { name: 'See it running' }).click();
  await expect(page).toHaveURL(/\/demo\//);
  await page.goto('/app/#signin');
  await page.getByRole('link', { name: 'See the demo' }).click();
  await expect(page).toHaveURL(/\/demo\//);
});
