import { expect, test } from '@playwright/test';

test('the dashboard boots and reaches the API', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Meter' })).toBeVisible();
  await expect(page.getByTestId('api-status')).toHaveText('API: up');
});
