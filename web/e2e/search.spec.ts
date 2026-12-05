import { test, expect } from '@playwright/test';

test('search shows only rooms with enough seats', async ({ page }) => {
  await page.goto('/#schedule');
  await page.getByRole('searchbox', { name: 'Find a room', exact: true }).fill('Wednesday 1:15 min class with capacity at least 50');

  const results = page.locator('#room-search-panel').getByRole('table');
  await expect(results.getByRole('button', { name: 'SN014' })).toBeVisible();
  await expect(results.getByRole('button', { name: 'FB008' })).toBeHidden();
});
