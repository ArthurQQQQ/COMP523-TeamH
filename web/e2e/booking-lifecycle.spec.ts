import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

// These tests use the guarded loopback demo only. Every changed row belongs to this attempt.
// No response interception: UI actions and subsequent GETs exercise the real demo backend.
interface Reservation {
  id: string;
  title: string;
  description: string | null;
  roomId: string;
  room: { name: string };
  source: string;
  status: string;
  days: string[];
  startDate: string;
  endDate: string;
  startMinute: number;
  endMinute: number;
}

async function reservations(request: APIRequestContext): Promise<Reservation[]> {
  const response = await request.get('/api/schedule');
  expect(response.ok()).toBe(true);
  return (await response.json()).reservations;
}

async function showDate(page: Page, date: string) {
  await page.getByRole('searchbox', { name: 'Find a room' }).click();
  await page.getByLabel('Or one date', { exact: true }).fill(date);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
}

function bookingButton(page: Page, title: string): Locator {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return page.getByRole('region', { name: 'Room timeline' }).getByRole('button', { name: new RegExp(`^${escaped},`) });
}

async function expectSavedNotice(page: Page, message: string, calendarMessage: string) {
  const notice = page.getByRole('status').filter({ hasText: message });
  await expect(notice).toContainText(message);
  await expect(notice).toContainText(calendarMessage);
  await expect(notice).toContainText('Spreadsheet sync is off.');
}

function addDays(date: string, days: number) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

// A previous interrupted run may leave its own UUID row behind. Select a free,
// bounded summer date through real read-only checks instead of deleting that row.
async function freeLifecycleDate(request: APIRequestContext, baseline: string, repeating: boolean) {
  const schedule = await (await request.get('/api/schedule')).json();
  const roomId = (name: string) => schedule.rooms.find((room: { name: string }) => room.name === name)?.id;
  expect(roomId('FB009')).toBeTruthy();
  expect(roomId('SN011')).toBeTruthy();
  for (let week = 0; week < 9; week++) {
    const startDate = addDays(baseline, week * 7);
    const endDate = repeating ? addDays(startDate, 14) : startDate;
    const days = [['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][new Date(`${startDate}T00:00:00Z`).getUTCDay()]];
    const checks = await Promise.all([
      { roomId: roomId('FB009'), startMinute: 840, endMinute: 900 },
      { roomId: roomId('SN011'), startMinute: 915, endMinute: 975 },
    ].map((slot) => request.post('/api/bookings', { data: {
      ...slot, title: 'Fictional lifecycle read-only date check', startDate, endDate, days, dryRun: true,
    } })));
    const results = await Promise.all(checks.map(async (response) => {
      expect(response.ok()).toBe(true);
      const result = await response.json();
      expect(result.booking).toBeNull();
      expect(Array.isArray(result.conflicts)).toBe(true);
      return result;
    }));
    if (results.every((result) => result.conflicts.length === 0)) return startDate;
  }
  throw new Error('No free lifecycle slot found within the nine-week disposable summer test window.');
}

for (const repeating of [false, true]) {
  test(`${repeating ? 'weekly series' : 'one-time booking'} can be created, edited, and cancelled through the UI`, async ({ page, request, baseURL }) => {
    test.setTimeout(45_000);
    // The suite's global setup also checks this before any browser is launched.
    const origin = new URL(baseURL!);
    expect(origin.protocol).toBe('http:');
    expect(['127.0.0.1', 'localhost', '[::1]']).toContain(origin.hostname);
    const guard = await request.get('/api/demo-status');
    expect(guard.ok()).toBe(true);
    expect(await guard.json()).toEqual({ demo: true });

    const project = test.info().project.name;
    const dates = {
      chromium: ['2027-06-07', '2027-07-05'],
      firefox: ['2027-06-08', '2027-07-06'],
      webkit: ['2027-06-09', '2027-07-07'],
    }[project]!;
    const firstDate = await freeLifecycleDate(request, dates[repeating ? 1 : 0], repeating);
    const lastDate = repeating ? addDays(firstDate, 14) : firstDate;
    const occurrenceDates = repeating ? [firstDate, addDays(firstDate, 7), lastDate] : [firstDate];
    const weekday = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][new Date(`${firstDate}T00:00:00Z`).getUTCDay()];
    const title = `Fictional COMP523 ${repeating ? 'series' : 'booking'} lifecycle ${project} ${randomUUID()}`;
    const editedTitle = `${title} revised`;
    const initialDescription = 'Fictional browser acceptance fixture; no official calendar reservation.';
    const editedDescription = 'Fictional fixture revised through the edit dialog.';
    let createdId: string | null = null;
    let cancelledThroughUI = false;

    await page.goto('/#schedule');
    try {
      await page.getByRole('button', { name: 'Reserve a room', exact: true }).click();
      const createDialog = page.getByRole('dialog', { name: 'Reserve a room', exact: true });
      await createDialog.getByLabel('Title', { exact: true }).fill(title);
      await createDialog.getByLabel('Room').selectOption({ label: 'FB009 (80 seats)' });
      await createDialog.getByLabel('Date', { exact: true }).fill(firstDate);
      await createDialog.getByLabel('Start', { exact: true }).fill('14:00');
      await createDialog.getByLabel('End', { exact: true }).fill('15:00');
      await createDialog.getByLabel('Description (goes to the spreadsheet)').fill(initialDescription);
      if (repeating) {
        await createDialog.getByLabel('Repeat every week', { exact: true }).check();
        await createDialog.getByLabel('until', { exact: true }).fill(lastDate);
        await expect(createDialog).toContainText('on all 3 dates');
      }
      const createResponsePromise = page.waitForResponse((response) =>
        new URL(response.url()).pathname === '/api/bookings' && response.request().method() === 'POST');
      await createDialog.getByRole('button', { name: 'Reserve room', exact: true }).click();
      const createResponse = await createResponsePromise;
      expect(createResponse.ok()).toBe(true);
      const created = await createResponse.json();
      // Capture ownership before any assertions that could fail; cleanup cannot touch fixture rows.
      if (created.booking?.title === title && typeof created.booking?.id === 'string') createdId = created.booking.id;
      expect(createdId).toBeTruthy();
      expect(created).toMatchObject({
        booking: { title, source: 'LOCAL', status: 'ACTIVE', startMinute: 840, endMinute: 900 },
        calendarSync: { ok: true, message: "Added to FB009's Google Calendar (mock)." },
        sheetSync: { ok: true, message: 'Spreadsheet sync is off.' },
      });
      await expectSavedNotice(page, 'Room reserved.', "Added to FB009's Google Calendar (mock).");
      await expect.poll(async () => (await reservations(request)).find((row) => row.id === createdId)).toMatchObject({
        title, description: initialDescription, source: 'LOCAL', status: 'ACTIVE', room: { name: 'FB009' },
        days: [weekday], startDate: `${firstDate}T00:00:00.000Z`, endDate: `${lastDate}T00:00:00.000Z`,
        startMinute: 840, endMinute: 900,
      });

      // Reload to prove the visible event comes back from persisted schedule data.
      await page.reload();
      for (const date of occurrenceDates) {
        await showDate(page, date);
        await expect(bookingButton(page, title)).toBeVisible();
      }
      await showDate(page, addDays(firstDate, 1));
      await expect(bookingButton(page, title)).toHaveCount(0);
      await showDate(page, firstDate);
      await bookingButton(page, title).click();
      const detail = page.getByRole('dialog', { name: title, exact: true });
      await expect(detail).toContainText('Room booking (this app)');
      await expect(detail).toContainText('Booked in this app');
      await expect(detail).toContainText(initialDescription);
      if (repeating) await expect(detail).toContainText('Every');
      await detail.getByRole('button', { name: 'Edit booking', exact: true }).click();

      const editDialog = page.getByRole('dialog', { name: 'Edit booking', exact: true });
      await expect(editDialog.getByLabel('Title', { exact: true })).toHaveValue(title);
      await expect(editDialog.getByLabel('Repeat every week', { exact: true })).toBeChecked({ checked: repeating });
      await editDialog.getByLabel('Title', { exact: true }).fill(editedTitle);
      await editDialog.getByLabel('Room').selectOption({ label: 'SN011 (60 seats)' });
      await editDialog.getByLabel('Start', { exact: true }).fill('15:15');
      await editDialog.getByLabel('End', { exact: true }).fill('16:15');
      await editDialog.getByLabel('Description (goes to the spreadsheet)').fill(editedDescription);
      const editResponsePromise = page.waitForResponse((response) =>
        new URL(response.url()).pathname === `/api/bookings/${createdId}` && response.request().method() === 'PATCH');
      await editDialog.getByRole('button', { name: 'Save changes', exact: true }).click();
      const editResponse = await editResponsePromise;
      expect(editResponse.ok()).toBe(true);
      expect(await editResponse.json()).toMatchObject({
        booking: { id: createdId, title: editedTitle, source: 'LOCAL', startMinute: 915, endMinute: 975 },
        calendarSync: { ok: true, message: "Added to SN011's Google Calendar (mock)." },
        sheetSync: { ok: true, message: 'Spreadsheet sync is off.' },
      });
      await expectSavedNotice(page, 'Booking updated.', "Added to SN011's Google Calendar (mock).");
      await expect.poll(async () => (await reservations(request)).find((row) => row.id === createdId)).toMatchObject({
        title: editedTitle, description: editedDescription, source: 'LOCAL', status: 'ACTIVE', room: { name: 'SN011' },
        days: [weekday], startDate: `${firstDate}T00:00:00.000Z`, endDate: `${lastDate}T00:00:00.000Z`,
        startMinute: 915, endMinute: 975,
      });

      await page.reload();
      for (const date of occurrenceDates) {
        await showDate(page, date);
        await expect(bookingButton(page, title)).toHaveCount(0);
        await expect(bookingButton(page, editedTitle)).toHaveAccessibleName(/, SN011,.*3:15.*4:15/);
      }
      await bookingButton(page, editedTitle).click();
      const editedDetail = page.getByRole('dialog', { name: editedTitle, exact: true });
      await expect(editedDetail).toContainText('Booked in this app');
      await expect(editedDetail).toContainText(editedDescription);
      await editedDetail.getByRole('button', { name: 'Cancel booking…', exact: true }).click();
      await expect(editedDetail).toContainText('Cancel this booking?');
      // Opening confirmation is reversible and has not removed the active record.
      expect((await reservations(request)).find((row) => row.id === createdId)).toMatchObject({ status: 'ACTIVE' });
      const cancelResponsePromise = page.waitForResponse((response) =>
        new URL(response.url()).pathname === '/api/bookings/cancel' && response.request().method() === 'POST');
      await editedDetail.getByRole('button', { name: 'Yes, cancel it', exact: true }).click();
      const cancelResponse = await cancelResponsePromise;
      expect(cancelResponse.ok()).toBe(true);
      expect(cancelResponse.request().postDataJSON()).toEqual({ ids: [createdId] });
      expect(await cancelResponse.json()).toMatchObject({ cancelled: 1, sheetSync: { ok: true, message: 'Spreadsheet sync is off.' } });
      cancelledThroughUI = true;
      await expect(page.getByRole('status').filter({ hasText: 'Cancelled this date.' })).toContainText('Spreadsheet sync is off.');
      await expect.poll(async () => (await reservations(request)).some((row) => row.id === createdId)).toBe(false);

      await page.reload();
      for (const date of occurrenceDates) {
        await showDate(page, date);
        await expect(bookingButton(page, editedTitle)).toHaveCount(0);
      }
      // The backend also treats the cancelled series as free on every original occurrence.
      const scheduleResponse = await request.get('/api/schedule');
      expect(scheduleResponse.ok()).toBe(true);
      const schedule = await scheduleResponse.json();
      const editedRoom = schedule.rooms.find((room: { name: string }) => room.name === 'SN011');
      // A read-only update check distinguishes a stored CANCELLED row from a missing row.
      const cancelledState = await request.patch(`/api/bookings/${createdId}`, { data: {
        roomId: editedRoom.id, title: editedTitle, startDate: firstDate, endDate: lastDate,
        days: [weekday], startMinute: 915, endMinute: 975, dryRun: true,
      } });
      expect(cancelledState.status()).toBe(400);
      expect(await cancelledState.json()).toMatchObject({ error: 'This booking is cancelled.' });
      for (const date of occurrenceDates) {
        const availability = await request.post('/api/bookings', { data: {
          roomId: editedRoom.id, title: `${title} availability check`, startDate: date,
          startMinute: 915, endMinute: 975, dryRun: true,
        } });
        expect(availability.ok()).toBe(true);
        expect(await availability.json()).toEqual({ booking: null, conflicts: [] });
      }
    } finally {
      if (createdId && !cancelledThroughUI) {
        const owned = (await reservations(request)).find((row) => row.id === createdId);
        if (owned) {
          expect([title, editedTitle]).toContain(owned.title);
          const cleanup = await request.post('/api/bookings/cancel', { data: { ids: [createdId] } });
          expect(cleanup.ok()).toBe(true);
          expect(await cleanup.json()).toMatchObject({ cancelled: 1 });
        }
      }
    }
  });
}
