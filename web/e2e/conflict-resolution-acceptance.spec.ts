import { test, expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { PrismaClient, type Weekday } from '@prisma/client';
import { randomUUID } from 'node:crypto';

test.skip(!process.env.COMP523_E2E_DATABASE_URL, 'Requires explicit authorized disposable-database conflict fixtures.');

interface ScheduleSnapshot {
  rooms: { id: string; name: string }[];
  reservations: { id: string; title: string; roomId: string; source: string; status: string; startMinute: number; endMinute: number }[];
  meetings: { id: string; roomId: string | null; source: string; course: { id: string } }[];
  conflicts: { meetingId: string; otherMeetingId: string }[];
}

async function schedule(request: APIRequestContext): Promise<ScheduleSnapshot> {
  const response = await request.get('/api/schedule');
  expect(response.ok()).toBe(true);
  return response.json();
}

// The normal booking API correctly rejects overlaps. Direct fixture writes are limited to
// UUID-owned fictional rows in the explicitly supplied full-core loopback demo database.
// No fallback to DATABASE_URL, no seeded-record edits, and no calendar-linked fixture rooms.
async function ownConflict(request: APIRequestContext, baseURL: string | undefined, info: TestInfo, courseInstead = false) {
  const supplied = process.env.COMP523_E2E_DATABASE_URL;
  if (!supplied) throw new Error('An explicit disposable database override is required.');
  const database = new URL(supplied);
  const server = new URL(baseURL!);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'];
  if (!['postgresql:', 'postgres:'].includes(database.protocol) || !loopback.includes(database.hostname) ||
      database.port !== '55429' || !/^\/comp523_fullcore_[a-zA-Z0-9_]+_demo$/.test(database.pathname) ||
      server.protocol !== 'http:' || !loopback.includes(server.hostname) || server.username || server.password) {
    throw new Error('Conflict fixtures require the authorized loopback full-core demo server and database.');
  }
  const guard = await request.get('/api/demo-status');
  expect(guard.ok()).toBe(true);
  expect(await guard.json()).toEqual({ demo: true });

  const marker = randomUUID();
  const room = { id: `conflict-room-${marker}`, name: `Fictional conflict room ${marker}` };
  const target = { id: `conflict-target-${marker}`, name: `Fictional move target ${marker}` };
  const keep = { id: `conflict-keep-${marker}`, title: `Fictional keep ${marker}` };
  const other = { id: `conflict-other-${marker}`, title: `Fictional other ${marker}` };
  const courseId = `conflict-course-${marker}`;
  const meetingId = `conflict-meeting-${marker}`;
  const courseCode = `FICTIONAL ${marker}`;
  const courseLabel = `${courseCode}-E2E`;
  const date = ({ chromium: '2028-02-07', firefox: '2028-02-08', webkit: '2028-02-09' })[info.project.name]!;
  const day = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][new Date(`${date}T00:00:00Z`).getUTCDay()] as Weekday;
  const actor = `fictional-conflict-${marker}@example.invalid`;
  const db = new PrismaClient({ datasources: { db: { url: supplied } } });
  let committed = false;
  const cleanup = async () => {
    try {
      if (committed) {
        // Own rooms cascade to their own reservations/logs, including the UI replacement.
        await db.$transaction([
          db.course.deleteMany({ where: { id: courseId } }),
          db.room.deleteMany({ where: { id: { in: [room.id, target.id] } } }),
        ]);
      }
    } finally { await db.$disconnect(); }
  };

  try {
    const actual = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    expect(actual[0].name).toBe(database.pathname.slice(1));
    await db.$transaction(async (tx) => {
      await tx.room.create({ data: { ...room, capacity: 30, category: 'Classroom', googleCalendarId: null } });
      const slot = { roomId: room.id, days: [day], startMinute: 840, endMinute: 900,
        startDate: new Date(`${date}T00:00:00Z`), endDate: new Date(`${date}T00:00:00Z`) };
      await tx.roomReservation.create({ data: { ...keep, ...slot, source: 'LOCAL',
        externalId: `local-${keep.id}`, createdBy: actor, organizer: actor } });
      if (courseInstead) {
        await tx.room.create({ data: { ...target, capacity: 40, category: 'Classroom', googleCalendarId: null } });
        await tx.course.create({ data: { id: courseId, term: '2028SP', code: courseCode, section: 'E2E',
          title: `Fictional moving course ${marker}`, expectedEnrollment: 12,
          meetings: { create: { id: meetingId, ...slot, source: 'LOCAL' } } } });
      } else {
        await tx.roomReservation.create({ data: { ...other, ...slot, source: 'LOCAL',
          externalId: `local-${other.id}`, createdBy: actor, organizer: actor } });
      }
    });
    committed = true;
    const initial = await schedule(request);
    // Establish server/database binding before any UI mutation is permitted.
    expect(initial.rooms.find((item) => item.id === room.id)).toEqual(expect.objectContaining(room));
    expect(initial.reservations.find((item) => item.id === keep.id)).toMatchObject({ ...keep, roomId: room.id, source: 'LOCAL', status: 'ACTIVE' });
    const otherId = courseInstead ? meetingId : other.id;
    expect(initial.conflicts.some((item) => [item.meetingId, item.otherMeetingId].includes(keep.id) &&
      [item.meetingId, item.otherMeetingId].includes(otherId))).toBe(true);
    await info.attach('fictional-conflict-fixture', { body: JSON.stringify({ room, target: courseInstead ? target : null,
      keep, other: courseInstead ? { id: meetingId, title: courseLabel } : other, date, retained: false }, null, 2), contentType: 'application/json' });
    return { db, cleanup, room, target, keep, other, meetingId, courseId, courseLabel, date, ownIds: [keep.id, otherId] };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

type Fixture = Awaited<ReturnType<typeof ownConflict>>;

async function openResolution(page: Page, fixture: Fixture) {
  await page.goto('/#schedule');
  const panel = page.locator('details.problems-panel');
  await panel.locator('summary').click();
  const row = panel.locator('li').filter({ hasText: fixture.keep.title }).filter({ hasText: fixture.room.name });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(fixture.date);
  await row.getByRole('button', { name: /^Resolve / }).click();
  const dialog = page.getByRole('dialog', { name: `Conflict in ${fixture.room.name}`, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectResolved(page: Page, request: APIRequestContext, fixture: Fixture) {
  const notice = page.getByRole('status').filter({ hasText: 'Conflict resolved.' });
  await expect(notice).toContainText('Spreadsheet sync is off.');
  await expect.poll(async () => (await schedule(request)).conflicts.filter((item) =>
    fixture.ownIds.includes(item.meetingId) || fixture.ownIds.includes(item.otherMeetingId))).toEqual([]);
  await page.reload();
  await expect(page.locator('details.problems-panel li').filter({ hasText: fixture.keep.title })).toHaveCount(0);
}

test('shows loaded Google Calendar source evidence before a staff decision', async ({ page, request, baseURL }, info) => {
  const fixture = await ownConflict(request, baseURL, info);
  try {
    const eventLink = 'https://calendar.google.com/calendar/event?eid=fictional-source-evidence';
    await fixture.db.roomReservation.update({ where: { id: fixture.other.id }, data: {
      source: 'GOOGLE_CALENDAR', htmlLink: eventLink, lastSyncedAt: new Date('2026-12-05T18:00:00Z'),
    } });
    const dialog = await openResolution(page, fixture);
    const googleSide = dialog.getByText(fixture.other.title, { exact: true }).locator('..');
    await expect(googleSide.getByText('Google Calendar', { exact: true })).toBeVisible();
    await expect(googleSide.getByText('Last synced', { exact: true })).toBeVisible();
    await expect(googleSide.getByRole('link', { name: 'Open in Google Calendar' })).toHaveAttribute('href', eventLink);
    await expect(dialog.getByText('Booked in this app', { exact: true })).toBeVisible();
    expect(await fixture.db.roomReservation.count({ where: { id: { in: fixture.ownIds }, status: 'ACTIVE' } })).toBe(2);
  } finally { await fixture.cleanup(); }
});

test('keeping one fictional booking cancels only the conflicting booking', async ({ page, request, baseURL }, info) => {
  const fixture = await ownConflict(request, baseURL, info);
  try {
    const dialog = await openResolution(page, fixture);
    await dialog.getByText(fixture.keep.title, { exact: true }).locator('..').getByRole('button', { name: 'Keep this one', exact: true }).click();
    await expect(dialog).toContainText(`Cancel ${fixture.other.title} on the clashing date.`);
    // Selecting a side is reviewable: neither record changes until confirmation.
    expect((await schedule(request)).reservations.filter((row) => fixture.ownIds.includes(row.id))).toHaveLength(2);
    const resolving = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/conflicts/resolve' && response.request().method() === 'POST');
    await dialog.getByRole('button', { name: `Keep ${fixture.keep.title}`, exact: true }).click();
    const response = await resolving;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toEqual({ action: 'keep', keep: { kind: 'reservation', ids: [fixture.keep.id] },
      other: { kind: 'reservation', ids: [fixture.other.id] } });
    expect(await response.json()).toMatchObject({ summary: ['Cancelled 1 booking date(s).'], sheetSync: { ok: true, message: 'Spreadsheet sync is off.' } });
    await expectResolved(page, request, fixture);
    const persisted = await schedule(request);
    expect(persisted.reservations.filter((row) => row.roomId === fixture.room.id)).toEqual([expect.objectContaining({ id: fixture.keep.id, status: 'ACTIVE', source: 'LOCAL' })]);
    expect(await fixture.db.roomReservation.findUnique({ where: { id: fixture.other.id }, select: { status: true } })).toEqual({ status: 'CANCELLED' });
    const audit = await fixture.db.changeLog.findMany({ where: { reservationId: fixture.other.id }, select: { field: true, newValue: true, changedBy: true } });
    expect(audit).toContainEqual({ field: 'status', newValue: 'Cancelled', changedBy: 'demo@localhost.invalid' });
    await info.attach('keep-resolution-readback', { body: JSON.stringify({ active: persisted.reservations.filter((row) => row.roomId === fixture.room.id), audit }, null, 2), contentType: 'application/json' });
  } finally { await fixture.cleanup(); }
});

test('replacing both conflicting fictional bookings persists one new local booking', async ({ page, request, baseURL }, info) => {
  const fixture = await ownConflict(request, baseURL, info);
  const title = `Fictional replacement ${randomUUID()}`;
  try {
    const dialog = await openResolution(page, fixture);
    await dialog.getByRole('button', { name: 'Replace both with a new booking…', exact: true }).click();
    const replacement = page.getByRole('dialog', { name: 'Replace with a new booking', exact: true });
    await expect(replacement).toContainText(`Clears ${fixture.keep.title}`);
    await expect(replacement).toContainText(fixture.other.title);
    await expect(replacement.getByLabel('Room')).toHaveValue(fixture.room.id);
    await replacement.getByLabel('Title', { exact: true }).fill(title);
    await replacement.getByLabel('Start', { exact: true }).fill('13:30');
    await replacement.getByLabel('End', { exact: true }).fill('15:30');
    await replacement.getByLabel('Description (goes to the spreadsheet)').fill('Fictional replacement created through actual conflict UI.');
    const resolving = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/conflicts/resolve' && response.request().method() === 'POST');
    await replacement.getByRole('button', { name: 'Replace with this booking', exact: true }).click();
    const response = await resolving;
    expect(response.ok()).toBe(true);
    const sent = response.request().postDataJSON();
    expect(sent.action).toBe('replace');
    expect(sent.sides.flatMap((side: { ids: string[] }) => side.ids).sort()).toEqual([...fixture.ownIds].sort());
    expect(sent.booking).toMatchObject({ roomId: fixture.room.id, title, startMinute: 810, endMinute: 930 });
    const result = await response.json();
    expect(result.summary.filter((line: string) => line === 'Cancelled 1 booking date(s).')).toHaveLength(2);
    expect(result.summary).toContain(`Booked "${title}" in its place.`);
    const sourceNotice = `${fixture.room.name} has no Google Calendar, so only this app has the booking.`;
    expect(result.summary).toContain(sourceNotice);
    await expect(page.getByRole('status').filter({ hasText: 'Conflict resolved.' })).toContainText(sourceNotice);
    await expectResolved(page, request, fixture);
    const persisted = await schedule(request);
    const active = persisted.reservations.filter((row) => row.roomId === fixture.room.id);
    expect(active).toEqual([expect.objectContaining({ title, source: 'LOCAL', status: 'ACTIVE', startMinute: 810, endMinute: 930 })]);
    expect(await fixture.db.roomReservation.count({ where: { id: { in: fixture.ownIds }, status: 'CANCELLED' } })).toBe(2);
    await info.attach('replacement-resolution-readback', { body: JSON.stringify({ active, summary: result.summary }, null, 2), contentType: 'application/json' });
  } finally { await fixture.cleanup(); }
});

test('keeping a fictional booking moves its conflicting course to the chosen available room', async ({ page, request, baseURL }, info) => {
  const fixture = await ownConflict(request, baseURL, info, true);
  try {
    const dialog = await openResolution(page, fixture);
    await dialog.getByText(fixture.keep.title, { exact: true }).locator('..').getByRole('button', { name: 'Keep this one', exact: true }).click();
    await dialog.getByLabel(`Move ${fixture.courseLabel} to`, { exact: true }).selectOption(fixture.target.id);
    const resolving = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/conflicts/resolve' && response.request().method() === 'POST');
    await dialog.getByRole('button', { name: `Keep ${fixture.keep.title}`, exact: true }).click();
    const response = await resolving;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toEqual({ action: 'keep', keep: { kind: 'reservation', ids: [fixture.keep.id] },
      other: { kind: 'course', ids: [fixture.meetingId] }, moveToRoomId: fixture.target.id });
    const result = await response.json();
    const moved = `Course room: ${fixture.room.name} → ${fixture.target.name}.`;
    expect(result.summary).toContain(moved);
    await expect(page.getByRole('status').filter({ hasText: 'Conflict resolved.' })).toContainText(moved);
    await expectResolved(page, request, fixture);
    const persisted = await schedule(request);
    expect(persisted.meetings.find((row) => row.id === fixture.meetingId)).toMatchObject({ roomId: fixture.target.id, source: 'LOCAL', course: { id: fixture.courseId } });
    expect(persisted.reservations.find((row) => row.id === fixture.keep.id)).toMatchObject({ roomId: fixture.room.id, status: 'ACTIVE' });
    const audit = await fixture.db.changeLog.findMany({ where: { meetingId: fixture.meetingId }, select: { field: true, oldValue: true, newValue: true, changedBy: true } });
    expect(audit).toContainEqual({ field: 'room', oldValue: fixture.room.name, newValue: fixture.target.name, changedBy: 'demo@localhost.invalid' });
    await info.attach('move-resolution-readback', { body: JSON.stringify({ meeting: persisted.meetings.find((row) => row.id === fixture.meetingId), audit }, null, 2), contentType: 'application/json' });
  } finally { await fixture.cleanup(); }
});
