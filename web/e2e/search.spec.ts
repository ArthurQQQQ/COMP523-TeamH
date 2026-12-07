import { test, expect } from '@playwright/test';

test('search shows only rooms with enough seats', async ({ page }) => {
  await page.goto('/');
  // Wait until the page is interactive (the panel opens on focus), or the typed text can be lost to
  // hydration and every room is listed. WebKit on CI hit this.
  const box = page.getByLabel('Find a room');
  await box.click();
  await expect(page.locator('#room-search-panel')).toBeVisible();
  await box.fill('Wednesday 1:15 min class with capacity at least 50');
  await expect(page.getByLabel('Seats at least')).toHaveValue('50');

  const results = page.locator('#room-search-panel').getByRole('table');
  await expect(results.getByRole('button', { name: 'SN014' })).toBeVisible();
  await expect(results.getByRole('button', { name: 'FB008' })).toBeHidden();
});
