import { test, expect } from '@playwright/test';

test('room search accepts input only after delayed client scripts connect its handlers', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/_next/static/**', async (route) => {
    if (route.request().resourceType() === 'script') await pending;
    await route.continue();
  });
  // Inspect the server-rendered control before allowing React to hydrate it.
  await page.goto('/#schedule', { waitUntil: 'commit' });
  const input = page.getByRole('searchbox', { name: 'Find a room', exact: true });
  try {
    await expect(input).toBeDisabled();
  } finally { release(); }
  await expect(input).toBeEnabled();
  const query = 'Wednesday 1:15 min class with capacity at least 50';
  await input.fill(query);
  const results = page.locator('#room-search-panel').getByRole('table');
  await expect(results.getByRole('button', { name: 'SN014' })).toBeVisible();
  await expect(results.getByRole('button', { name: 'FB008' })).toBeHidden();
  await expect(input).toHaveValue(query);
});

test('search shows only rooms with enough seats', async ({ page }) => {
  await page.goto('/#schedule');
  const box = page.getByRole('searchbox', { name: 'Find a room', exact: true });
  await box.click();
  await expect(page.locator('#room-search-panel')).toBeVisible();
  await box.fill('Wednesday 1:15 min class with capacity at least 50');
  await expect(page.getByLabel('Seats at least')).toHaveValue('50');

  const results = page.locator('#room-search-panel').getByRole('table');
  await expect(results.getByRole('button', { name: 'SN014' })).toBeVisible();
  await expect(results.getByRole('button', { name: 'FB008' })).toBeHidden();
});
