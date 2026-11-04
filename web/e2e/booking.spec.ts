import { test, expect, type Page } from '@playwright/test';

// Opens the Reserve dialog, fills in FB009 from 9:00 to 10:00, and returns the Reserve button.
async function fillBooking(page: Page, date: string) {
  await page.getByRole('button', { name: 'Reserve a room' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Study group');
  await dialog.getByLabel('Room').selectOption({ label: 'FB009 (80 seats)' });
  await dialog.getByLabel('Date').fill(date);
  await dialog.getByLabel('Start').fill('09:00');
  await dialog.getByLabel('End').fill('10:00');
  return dialog.getByRole('button', { name: 'Reserve room' });
}

// Saves a real booking in the demo database: reset the demo data before running it again.
test('the same slot cannot be booked twice', async ({ page }) => {
  // A different date per browser, so the parallel runs don't clash.
  const date = {
    chromium: '2026-12-07',
    firefox: '2026-12-08',
    webkit: '2026-12-09',
  }[test.info().project.name]!;
  await page.goto('/');

  await (await fillBooking(page, date)).click();
  await expect(page.getByText('Room reserved.')).toBeVisible();

  await expect(await fillBooking(page, date)).toBeDisabled();
  await expect(page.getByText('FB009 is busy then')).toBeVisible();
});
