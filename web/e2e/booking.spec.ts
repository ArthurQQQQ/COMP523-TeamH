import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

// Opens the Reserve dialog and fills one hour in FB009.
async function fillBooking(page: Page, date: string, title: string, hour: number) {
  const hh = (value: number) => String(value).padStart(2, '0');
  await page.getByRole('button', { name: 'Reserve a room' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByLabel('Room').selectOption({ label: 'FB009 (80 seats)' });
  await dialog.getByLabel('Date').fill(date);
  await dialog.getByLabel('Start').fill(`${hh(hour)}:00`);
  await dialog.getByLabel('End').fill(`${hh(hour + 1)}:00`);
  return dialog.getByRole('button', { name: 'Reserve room' });
}

// Exercise a real demo booking, then cancel only the reservation created by this attempt.
test('the same slot cannot be booked twice', async ({ page, request }) => {
  // Exact dates outside the stored demo course fixtures, one per browser.
  const date = {
    chromium: '2027-05-17',
    firefox: '2027-05-18',
    webkit: '2027-05-19',
  }[test.info().project.name]!;
  const hour = 9 + test.info().retry;
  const title = `COMP523 E2E booking ${test.info().project.name} ${randomUUID()}`;
  let createdId: string | null = null;
  await page.goto('/#schedule');

  try {
    const reserve = await fillBooking(page, date, title, hour);
    const responsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/bookings' && response.request().method() === 'POST');
    await reserve.click();
    const response = await responsePromise;
    expect(response.ok()).toBe(true);
    const result = await response.json();
    // The cancellation ID must come from this attempt's uniquely titled create response.
    if (result.booking?.title === title && typeof result.booking?.id === 'string') createdId = result.booking.id;
    expect(createdId).toBeTruthy();
    expect(result.booking).toMatchObject({ title, source: 'LOCAL', startMinute: hour * 60, endMinute: (hour + 1) * 60 });
    await expect(page.getByText('Room reserved.')).toBeVisible({ timeout: 20_000 });

    await expect(await fillBooking(page, date, `${title} duplicate`, hour)).toBeDisabled();
    await expect(page.getByText('FB009 is busy then')).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText(title);
  } finally {
    if (createdId) {
      const cancelled = await request.post('/api/bookings/cancel', { data: { ids: [createdId] } });
      expect(cancelled.ok()).toBe(true);
      expect(await cancelled.json()).toMatchObject({ cancelled: 1 });
    }
  }
});
