import { test, expect } from '@playwright/test';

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
  await expect(dialog.getByText('Conflict in SN011: COMP 301-001')).toBeVisible();

  await dialog.getByLabel('Start').fill('18:00');
  await dialog.getByLabel('End').fill('19:15');
  await expect(dialog.getByText('SN011 is free then.')).toBeVisible();
  await expect(dialog.getByText('Not in 25Live yet')).toBeVisible();

  await dialog.getByRole('button', { name: 'Add section' }).click();
  await expect(page.getByText(`${code}-001 added.`)).toBeVisible();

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
  await expect(dialog.getByText('FB007 is free then.')).toBeVisible();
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
  await expect(page.getByRole('heading', { name: `Term Planner — ${to}` })).toBeVisible();

  await page.getByRole('button', { name: 'Delete term plan…' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByText("It can't be undone.")).toBeVisible();
  // Other tests may add a section to Fall 2026 while this one copies it, so don't count them.
  await dialog.getByRole('button', { name: /^Delete \d+ section\(s\)$/ }).click();
  await expect(page.getByText(new RegExp(`Deleted \\d+ planned section\\(s\\) of ${to}\\.`))).toBeVisible();
  await expect(page.getByRole('option', { name: to })).toHaveCount(0);

  // The 25Live term can't be deleted: everything in it is in 25Live.
  await page.goto('/planner?term=2026FA');
  await expect(page.getByRole('button', { name: 'Delete term plan…' })).toBeDisabled();
});
