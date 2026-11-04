import { test, expect } from '@playwright/test';

test('search shows only rooms with enough seats', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Find a room').fill('Wednesday 1:15 min class with capacity at least 50');

  const results = page.locator('#room-search-panel').getByRole('table');
  await expect(results.getByRole('button', { name: 'SN014' })).toBeVisible();
  await expect(results.getByRole('button', { name: 'FB008' })).toBeHidden();
});
