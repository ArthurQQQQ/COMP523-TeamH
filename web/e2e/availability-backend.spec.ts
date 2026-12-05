import { test, expect, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { AvailabilitySnapshotSchema } from '../src/lib/room-availability';

// An explicitly configured fictional file exercises the real source reader and
// HTTP privacy projection. It never overwrites a school snapshot or calls a model.
const fixturePath = process.env.COMP523_E2E_AVAILABILITY_FILE;
const fixtureName = 'Fictional E2E backend availability';
const privateMarker = 'E2E_PRIVATE_TITLE_MUST_NOT_ESCAPE';
const unknownMarker = 'E2E_UNKNOWN_TITLE_MUST_NOT_ESCAPE';

test.describe('real backend availability with a fictional source', () => {
  test.skip(!fixturePath, 'Configure the same fictional availability file on the mock server and test runner.');

  test.beforeAll(async () => {
    if (!fixturePath || !isAbsolute(fixturePath) || !/^comp523-e2e-availability-[a-f0-9]{8}\.json$/.test(basename(fixturePath))) {
      throw new Error('Use a dedicated, explicitly named comp523-e2e-availability-xxxxxxxx.json fixture.');
    }
    const fixture = AvailabilitySnapshotSchema.parse({
      version: 1, name: fixtureName, method: 'browser_observation', sourceUrl: null,
      capturedAt: new Date().toISOString(), timezone: 'America/New_York',
      scope: { from: '2031-04-08', to: '2031-04-08', startMinute: 360, endMinute: 1440, includesRequested: true, complete: false },
      rooms: [{ name: 'SN011', sourceName: 'Fictional SN011', sourceSpaceId: null, capacity: 66 }],
      occurrences: [
        { id: 'fictional-public', room: 'SN011', date: '2031-04-08', startMinute: 545, endMinute: 595, eventStartMinute: 545, eventEndMinute: 595, label: 'Fictional public seminar', visibility: 'visible', status: 'Confirmed', reference: null },
        { id: 'private-source-id-must-not-escape', room: 'SN011', date: '2031-04-08', startMinute: 540, endMinute: 600, eventStartMinute: 550, eventEndMinute: 590, label: privateMarker, visibility: 'private', status: 'PRIVATE_STATUS', reference: 'PRIVATE_REFERENCE' },
        { id: 'unknown-source-id-must-not-escape', room: 'SN011', date: '2031-04-08', startMinute: 555, endMinute: 585, eventStartMinute: 560, eventEndMinute: 580, label: unknownMarker, visibility: 'unknown', status: 'UNKNOWN_STATUS', reference: 'UNKNOWN_REFERENCE' },
      ],
    });
    try { await writeFile(fixturePath, JSON.stringify(fixture), { flag: 'wx' }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const previous = AvailabilitySnapshotSchema.parse(JSON.parse(await readFile(fixturePath, 'utf8')));
      if (previous.name !== fixtureName || previous.occurrences[1]?.label !== privateMarker) {
        throw new Error('Refusing to replace a file that is not this test-owned fictional fixture.');
      }
    }
  });

  async function ask(page: Page, message: string) {
    const panel = page.getByLabel('Agent workspace', { exact: true });
    await expect(panel.getByRole('button', { name: 'Check connection', exact: true })).toBeVisible();
    await panel.getByLabel('Your request', { exact: true }).fill(message);
    await expect(panel.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
    const pending = page.waitForResponse(response => new URL(response.url()).pathname === '/api/planning/assistant' && response.request().method() === 'POST');
    await panel.getByRole('button', { name: 'Send', exact: true }).click();
    const response = await pending;
    expect(response.ok()).toBe(true);
    return { panel, result: await response.json(), request: response.request().postDataJSON() };
  }

  test('source-to-browser flow redacts private records and grounds Chinese time follow-ups', async ({ page }) => {
    await page.goto('/#assistant');
    const first = await ask(page, '查SN011在2031-04-08 09:00–10:00的快照占用');
    expect(first.result.mode).toBe('tools');
    expect(first.result.availability.source.name).toBe(fixtureName);
    expect(first.result.availability.status).toBe('busy');
    expect(first.result.availability.conflicts).toHaveLength(3);
    const hidden = first.result.availability.conflicts.filter((item: { visibility: string }) => item.visibility !== 'visible');
    expect(hidden.map((item: { label: string }) => item.label)).toEqual(['Private reservation', 'Undisclosed reservation']);
    for (const item of hidden) expect(item).toMatchObject({ id: expect.stringMatching(/^redacted-/), status: null, reference: null });
    expect(JSON.stringify(first.result)).not.toMatch(/E2E_PRIVATE|E2E_UNKNOWN|source-id-must-not-escape|PRIVATE_STATUS|PRIVATE_REFERENCE|UNKNOWN_STATUS|UNKNOWN_REFERENCE/);
    const evidence = first.panel.getByRole('region', { name: 'Room availability evidence', exact: true });
    await expect(evidence).toContainText('Fictional public seminar');
    await expect(evidence).toContainText('Private event');
    await expect(evidence).toContainText('Undisclosed event');
    await expect(evidence).toContainText('live recheck required');
    const next = await ask(page, '改查06:00–07:00');
    expect(next.result.availability.query).toMatchObject({ room: 'SN011', date: '2031-04-08', startMinute: 360, endMinute: 420 });
    expect(next.result.availability.status).toBe('no_conflict_in_snapshot');
    expect(JSON.stringify(next.request.history)).not.toMatch(/Fictional public seminar|fictional-public|PRIVATE|UNKNOWN|REFERENCE/);
    await expect(next.panel.getByText('No conflict in snapshot', { exact: true })).toBeVisible();
  });

  test('a real backend live request stays unknown rather than using the fictional snapshot', async ({ page }) => {
    await page.goto('/#assistant');
    const { panel, result } = await ask(page, '实时查SN011在2031-04-08 09:00–10:00是否空闲');
    expect(result.availability).toMatchObject({ status: 'unknown', reason: 'live_unavailable', requiresLiveRecheck: true });
    await expect(panel.getByText('Availability unverified', { exact: true })).toBeVisible();
    await expect(panel.getByText('Busy in snapshot', { exact: true })).toBeHidden();
  });

  test('a real backend out-of-scope query explains the missing coverage', async ({ page }) => {
    await page.goto('/#assistant');
    const { panel, result } = await ask(page, '查SN011在2031-04-09 09:00–10:00的快照占用');
    expect(result.availability).toMatchObject({ status: 'unknown', reason: 'outside_snapshot_scope' });
    await expect(panel.getByText('Availability unverified', { exact: true })).toBeVisible();
    await expect(panel).toContainText('超出快照');
  });
});
