import { test, expect } from '@playwright/test';

// Keep visible calendars on an actual teaching week, even when the suite runs after term ends.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-02T17:00:00Z'));
});

// Adds a section to the Fall 2026 demo plan, checks the live conflict check, then deletes it again.
test('the planner checks a new section as it is typed', async ({ page }) => {
  // A different course per browser, so the parallel runs don't clash.
  const code = { chromium: 'COMP 901', firefox: 'COMP 902', webkit: 'COMP 903' }[test.info().project.name]!;
  await page.goto('/planner?term=2026FA');

  await page.getByRole('button', { name: 'Add section' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Course').fill(code);
  await dialog.getByLabel('Title').fill('Planner test');
  await dialog.getByLabel('Room').selectOption({ label: 'SN011 (60 seats)' });
  await dialog.getByLabel('Tue', { exact: true }).uncheck();
  await dialog.getByLabel('Thu', { exact: true }).uncheck();
  await dialog.getByLabel('Mon', { exact: true }).check();
  await dialog.getByLabel('Wed', { exact: true }).check();

  // COMP 301 is in SN011 on Mon/Wed 1:25–2:40.
  await dialog.getByLabel('Start').fill('13:25');
  await dialog.getByLabel('End').fill('14:40');
  await expect(dialog.getByText(/^Conflict in SN011:.*COMP 301-001 \(Mon\/Wed\)/)).toBeVisible();
  // Keep the differently timed calendar event in the occupancy check as well.
  await expect(dialog.getByText(/^Conflict in SN011:.*COMP 301 001 \(Mon\/Wed\)/)).toBeVisible();

  await dialog.getByLabel('Start').fill('18:00');
  await dialog.getByLabel('End').fill('19:15');
  await expect(dialog.getByText('No conflicts in loaded data for SN011 then.')).toBeVisible();
  await expect(dialog.getByText('Not in 25Live yet')).toBeVisible();

  // Confirmed sections go on the room's Google Calendar (the demo's fake calendar).
  await dialog.getByLabel('Status').selectOption('CONFIRMED');
  await dialog.getByRole('button', { name: 'Add section' }).click();
  await expect(page.getByText(`${code}-001 added.`)).toBeVisible();
  await expect(page.getByText("Added to the room's Google Calendar (mock).")).toBeVisible();

  // Clean up: a section that only exists in the plan can be deleted.
  await page.getByRole('button', { name: `${code}-001` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(`${code}-001 deleted from the plan.`)).toBeVisible();
});

// The week calendar edits the same plan as the table: clicking a section opens its edit dialog.
test('clicking a section on the planner calendar opens it for editing', async ({ page }) => {
  await page.goto('/planner?term=2026FA');
  await page.getByRole('button', { name: 'Week calendar' }).click();
  await page.getByRole('button', { name: /COMP 455-1 \/ / }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Edit COMP 455-001' })).toBeVisible();
  await expect(dialog.getByText('No conflicts in loaded data for FB007 then.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

// Rows pasted from the department's planning sheet are checked before anything is saved.
test('the planner previews rows pasted from the planning sheet', async ({ page }) => {
  await page.goto('/planner?term=2026FA');
  await page.getByRole('button', { name: 'Import from sheet…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Rows from the sheet').fill(
    [
      'Course Num\tSec\tMeeting pattern\tInstructor\tRoom\tCap\tTODO\tStatus',
      '455\t1\tTuTh 9:30AM - 10:45AM\tInstructor F\tSitterson FB007\t48\t\t',
      '777\t1\tMoWeFr 1:25PM - 2:15PM\tInstructor Z\tCarroll 0111\t200\t\t',
      '778\t1\tTuTh 8:00AM - 9:15AM\tInstructor Y\t\t30\t\t',
    ].join('\n'),
  );
  await dialog.getByRole('button', { name: 'Check rows' }).click();
  await expect(dialog.getByText('2 to add, 1 to update, 0 unchanged.')).toBeVisible();
  await expect(dialog.getByText('COMP 455-001: update — cap 45 -> 48')).toBeVisible();
  await expect(dialog.getByText('COMP 777-001: add — campus room Carroll 0111')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Import 3' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

// A term plan started by copying can be deleted again; 25Live's sections are never touched.
test('a copied term plan can be deleted', async ({ page }) => {
  const to = { chromium: 'Fall 2030', firefox: 'Fall 2031', webkit: 'Fall 2032' }[test.info().project.name]!;
  const year = to.slice(-4);
  await page.goto('/planner?term=2026FA');
  await page.getByRole('button', { name: 'New term plan…' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('New term').fill(to);
  await dialog.getByLabel('First day of classes').fill(`${year}-08-19`);
  await dialog.getByLabel('Last day of classes').fill(`${year}-12-06`);
  await dialog.getByRole('button', { name: 'Copy sections' }).click();
  await expect(page.getByRole('heading', { name: `Term planner — ${to}` })).toBeVisible();

  await page.getByRole('button', { name: 'Delete term plan…' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByText("It can't be undone.")).toBeVisible();
  // Other tests may add a section to Fall 2026 while this one copies it, so don't count them.
  await dialog.getByRole('button', { name: /^Delete \d+ section\(s\)$/ }).click();
  await expect(page.getByText(new RegExp(`Deleted \\d+ planned section\\(s\\) of ${to}\\.`))).toBeVisible();
  await expect(page.getByRole('option', { name: to })).toHaveCount(0);

  // (Fall 2026's 25Live sections can't be deleted; not checked here because the other tests add and
  // delete planned sections in Fall 2026 at the same time.)
});

// Rooms by time: dragging a section to another room and time opens it for editing there.
test('dragging a section on the rooms view moves it in the edit dialog', async ({ page }) => {
  // A Thursday inside the demo term, so the test doesn't depend on today's date (the term ends 12/8).
  await page.clock.setFixedTime(new Date('2026-10-01T10:00:00'));
  await page.goto('/planner?term=2026FA');
  await page.getByRole('button', { name: 'Rooms by time' }).click();
  // Thursday, when COMP 455 meets in FB007 at 9:30.
  for (let i = 0; i < 5 && !(await page.getByRole('heading', { name: /^Thursday/ }).isVisible()); i++) {
    await page.getByRole('button', { name: 'Next day' }).click();
  }
  const bar = page.locator('[data-room="FB007"]').getByRole('button', { name: /COMP 455-1/ });
  const target = page.locator('[data-room="FB009"]');
  await target.scrollIntoViewIfNeeded();
  const from = (await bar.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + 5, from.y + from.height / 2);
  await page.mouse.down();
  // One hour to the right, down to FB009.
  const hour = to.width / 13;
  await page.mouse.move(from.x + 5 + hour / 2, to.y + to.height / 2, { steps: 5 });
  await page.mouse.move(from.x + 5 + hour, to.y + to.height / 2, { steps: 5 });
  await page.mouse.up();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Edit COMP 455-001' })).toBeVisible();
  await expect(dialog.getByLabel('Room')).toHaveValue(await dialog.getByLabel('Room').locator('option', { hasText: 'FB009' }).getAttribute('value') ?? '');
  await expect(dialog.getByLabel('Start')).toHaveValue('10:30');
  await expect(dialog.getByText(/Differs from 25Live \(room FB007 → FB009; time/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

// A source mismatch needs review and must retain both source slots as occupied.
test('a mismatched Google Calendar course stays visible to conflict checking', async ({ page }) => {
  await page.goto('/');
  const issues = page.locator('.problems-panel');
  await issues.locator('summary').click();
  await expect(issues.getByText("Calendar doesn't match 25Live for COMP 301-001", { exact: true })).toBeVisible();
  await expect(issues.getByText(/Google Calendar has “COMP 301 001” Mon\/Wed 2:00 PM–3:15 PM in SN011/)).toBeVisible();
  await expect(issues.locator('li').filter({ hasText: /COMP 301 001 overlaps COMP 550-001|COMP 550-001 overlaps COMP 301 001/ })).toBeVisible();
});

// The term's sections go on the room calendars only after a preview of what would change.
test('updating Google Calendar for a term shows a preview first', async ({ page }) => {
  await page.goto('/planner?term=2026FA');
  await page.getByRole('button', { name: 'Update Google Calendar…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/change\(s\) to the demo \(mock\) calendars/)).toBeVisible();
  // A uniquely identified exact-time event can move; uncertain COMP 301 timing needs review.
  await expect(dialog.getByText("Move to another room's calendar (1)")).toBeVisible();
  await expect(dialog.getByText(/COMP 301-001: A related department calendar event has uncertain identity, dates or timing/)).toBeVisible();
  await expect(dialog.getByText('Department events updated in place', { exact: false })).toHaveCount(0);
  await expect(dialog.getByText(/COMP 560-001: no room in our buildings/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Apply \d+ change\(s\)$/ })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});
