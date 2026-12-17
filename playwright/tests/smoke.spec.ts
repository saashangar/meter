import { expect, test } from '@playwright/test';
import { adminKey } from './auth';

test('the calculator works before anything is connected', async ({ page }) => {
  await page.goto('/app/');
  await expect(page.getByRole('heading', { name: 'What are you selling?' })).toBeVisible();
  const keep = page.locator('#calcOdo');
  await expect(keep).toHaveAttribute('aria-label', /You keep \$[\d,]+ every month/);
  const before = await keep.getAttribute('aria-label');
  await page.getByRole('radio', { name: 'Coding agent' }).click();
  await expect(keep).not.toHaveAttribute('aria-label', before!);
  await expect(page.locator('#edge')).toContainText('losing you money');
  await expect(page.locator('#c-lines li')).toHaveCount(3);
});

test('signs in with the admin key, and only that key', async ({ page }) => {
  await page.goto('/app/#center');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.getByLabel('Admin key').fill('not-the-key');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText("That key doesn't open this Meter.");
  await page.getByLabel('Admin key').fill(adminKey);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Needs you' })).toBeVisible();
});
