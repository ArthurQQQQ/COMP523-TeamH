import { test, expect, type Page } from '@playwright/test';

// Opens the Reserve dialog, fills in FB009 for one hour from `hour`, and returns the Reserve button.
async function fillBooking(page: Page, date: string, hour: number) {
  const hh = (h: number) => String(h).padStart(2, '0');
  await page.getByRole('button', { name: 'Reserve a room' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Study group');
  await dialog.getByLabel('Room').selectOption({ label: 'FB009 (80 seats)' });
  await dialog.getByLabel('Date').fill(date);
  await dialog.getByLabel('Start').fill(`${hh(hour)}:00`);
  await dialog.getByLabel('End').fill(`${hh(hour + 1)}:00`);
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
  // A retry gets a new hour: the booking from a failed attempt is still in the database.
  const hour = 9 + test.info().retry;
  await page.goto('/');

  await (await fillBooking(page, date, hour)).click();
  // The first booking on a fresh dev server waits for the API route to compile, which is slow on CI.
  await expect(page.getByText('Room reserved.')).toBeVisible({ timeout: 20_000 });

  await expect(await fillBooking(page, date, hour)).toBeDisabled();
  await expect(page.getByText('FB009 is busy then')).toBeVisible();
});
