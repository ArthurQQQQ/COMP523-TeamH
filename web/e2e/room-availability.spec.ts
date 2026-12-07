import { test, expect, type Page } from '@playwright/test';
import type { RoomAvailabilityEvidence } from '../src/lib/room-availability';

// Controlled HTTP responses test the UI/privacy boundary. These are fictional fixtures,
// not a real provider call or a school availability certification.
const publicLabel = 'Fictional engineering clinic';
const sourceReference = 'FICTIONAL-SOURCE-REFERENCE';
const evidence = (status: 'busy' | 'no_conflict_in_snapshot' | 'unknown' = 'busy'): RoomAvailabilityEvidence => ({
  query: { room: 'SN011', date: '2040-02-06', startMinute: 900, endMinute: 990, requireLive: status === 'unknown' },
  generatedAt: '2040-02-04T06:50:00.000Z', status, requiresLiveRecheck: true,
  source: status === 'unknown' ? { kind: 'unavailable', name: 'UNC 25Live', method: 'none', capturedAt: null, sha256: null, url: null } : { kind: 'snapshot', name: 'Fictional portal observation', method: 'browser_observation', capturedAt: '2040-02-04T06:45:00.000Z', sha256: 'a'.repeat(64), url: 'https://25live.collegenet.com/pro/unc/#!/home/location/999999/availability/weekly' },
  room: status === 'unknown' ? { name: 'SN011', sourceName: null, sourceSpaceId: null, sourceCapacity: null, configuredCapacity: 60 } : { name: 'SN011', sourceName: 'SN-SN011', sourceSpaceId: '999999', sourceCapacity: 84, configuredCapacity: 60 },
  coverage: status === 'unknown' ? { status: 'unknown', from: null, to: null, startMinute: null, endMinute: null, requestedIncluded: null, reason: 'live_unavailable' } : { status: 'unknown', from: '2040-02-05', to: '2040-02-11', startMinute: 360, endMinute: 1440, requestedIncluded: true, reason: 'partial_snapshot' },
  conflicts: status === 'busy' ? [{ id: 'fixture-visible', date: '2040-02-06', startMinute: 910, endMinute: 980, eventStartMinute: 910, eventEndMinute: 980, label: publicLabel, visibility: 'visible', status: 'Confirmed', reference: sourceReference }] : [],
  omittedConflicts: 0, reason: status === 'busy' ? 'snapshot_overlap' : status === 'unknown' ? 'live_unavailable' : 'no_recorded_conflict', warnings: [],
});
const answer = (value = evidence()) => ({
  status: 'DRAFT', mode: 'model', preview: null, warnings: [], availability: value,
  explanation: value.status === 'busy' ? `SN011 在此快照有占用：${publicLabel}，15:10–16:20。完整覆盖和实时空闲尚未核实。` : '没有足够证据确认实时空闲；请核实最新日程。',
  activity: [{ tool: 'query_room_availability', status: 'complete' }],
});

async function openFixture(page: Page, replies: unknown[], model = true) {
  const requests: { action?: string; message?: string; history?: { role: string; content: string }[] }[] = [];
  await page.route('**/api/planning/assistant', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { mode: model ? 'model' : 'tools', model: model ? 'test/controlled-transport-not-live' : null } });
    if (route.request().method() !== 'POST') return route.abort();
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: replies[Math.min(requests.length - 1, replies.length - 1)] });
  });
  await page.goto('/#assistant');
  return { panel: page.getByLabel('Agent workspace'), requests };
}
async function ask(page: Page, message = '查 SN011 在 2040-02-06 下午3点到4点半是否有冲突') {
  const panel = page.getByLabel('Agent workspace');
  await panel.getByLabel('Your request', { exact: true }).fill(message);
  await panel.getByRole('button', { name: 'Send', exact: true }).click();
  return panel;
}

test('availability shows the source interval and its snapshot limitations', async ({ page }) => {
  const { panel, requests } = await openFixture(page, [answer()]);
  await ask(page);
  const card = panel.getByRole('region', { name: 'Room availability evidence', exact: true });
  await expect(card).toBeVisible();
  await expect(card).toContainText(publicLabel);
  await expect(card).toContainText('15:10');
  await expect(card).toContainText('16:20');
  await expect(card).toContainText('2040-02-06');
  await expect(card).toContainText('Snapshot');
  await expect(card).toContainText(/coverage.*unverified|unverified.*coverage/i);
  await card.getByText('Details', { exact: true }).click();
  await expect(card).toContainText('84');
  await expect(card).toContainText('60');
  await expect(card.locator('time[datetime="2040-02-04T06:45:00.000Z"]')).toHaveCount(1);
  expect(requests[0]).toMatchObject({ action: 'chat' });
  expect(requests[0]).not.toHaveProperty('csv');
});

test('no recorded conflict is qualified and never says the room is currently free', async ({ page }) => {
  const { panel } = await openFixture(page, [answer(evidence('no_conflict_in_snapshot'))]);
  await ask(page);
  await expect(panel.getByRole('region', { name: 'Room availability evidence', exact: true })).toContainText('No conflict in snapshot');
  await expect(panel).not.toContainText('Currently free');
  await expect(panel).not.toContainText('Live availability confirmed');
});

test('an unavailable live source remains unknown', async ({ page }) => {
  const { panel } = await openFixture(page, [answer(evidence('unknown'))]);
  await ask(page, '实时查 SN011 在2040-02-06下午3点到4点半空闲吗');
  await expect(panel.getByRole('region', { name: 'Room availability evidence', exact: true })).toContainText('Availability unverified');
  await expect(panel).toContainText('没有足够证据');
  const card = panel.getByRole('region', { name: 'Room availability evidence', exact: true });
  await expect(card).toContainText('Source unavailable');
  await card.getByText('Details', { exact: true }).click();
  await expect(card).toContainText('Captured not available');
  await expect(card.locator('time[datetime*="T"]')).toHaveCount(0);
  await expect(card).toContainText('Source unavailable for this request');
  await expect(card).not.toContainText('Fictional portal observation');
});

for (const visibility of ['private', 'unknown'] as const) {
  test(`${visibility} conflicts render as neutral blocking intervals`, async ({ page }) => {
    const value = evidence();
    value.conflicts = [{ ...value.conflicts[0], id: 'redacted-1', label: visibility === 'private' ? 'Private reservation' : 'Undisclosed reservation', visibility, reference: null, status: null }];
    const { panel } = await openFixture(page, [{ ...answer(value), explanation: '这个时段有未披露的占用。' }]);
    await ask(page);
    const card = panel.getByRole('region', { name: 'Room availability evidence', exact: true });
    await expect(card).toContainText(visibility === 'private' ? 'Private event' : 'Undisclosed event');
    await expect(card).toContainText('15:10–16:20');
    await expect(card).not.toContainText(publicLabel);
    await expect(card).not.toContainText('Confirmed');
  });
}

test('hold-only midnight slices do not present an empty event duration', async ({ page }) => {
  const value = evidence();
  value.query = { ...value.query, startMinute: 0, endMinute: 10 };
  value.conflicts = [{ ...value.conflicts[0], startMinute: 0, endMinute: 15, eventStartMinute: 0, eventEndMinute: 0 }];
  const { panel } = await openFixture(page, [answer(value)]);
  await ask(page);
  const card = panel.getByRole('region', { name: 'Room availability evidence', exact: true });
  await expect(card).toContainText('00:00–00:15');
  await expect(card).toContainText('Event occurs outside this dated slice');
  await expect(card).not.toContainText('Event: 00:00–00:00');
});

test('availability assistant history does not re-send source event details', async ({ page }) => {
  const { panel, requests } = await openFixture(page, [answer(), answer(evidence('no_conflict_in_snapshot'))]);
  await ask(page);
  await expect(panel.getByRole('region', { name: 'Room availability evidence', exact: true })).toBeVisible();
  await ask(page, '同一天4点20到4点半呢？');
  await expect.poll(() => requests.length).toBe(2);
  const assistantHistory = requests[1].history?.filter(turn => turn.role === 'assistant').map(turn => turn.content).join('\n') ?? '';
  expect(assistantHistory).not.toContain(publicLabel);
  expect(assistantHistory).not.toContain(sourceReference);
  expect(requests[1].history?.filter(turn => turn.role === 'user')[0].content).toContain('SN011');
});

test('availability evidence remains readable on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { panel } = await openFixture(page, [answer()]);
  await ask(page);
  const card = panel.getByRole('region', { name: 'Room availability evidence', exact: true });
  await expect(card).toBeVisible();
  await expect(card).toContainText(publicLabel);
  expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

test('the availability entry point accepts room questions without requiring a term', async ({ page }) => {
  const clarification = { status: 'DRAFT', mode: 'tools', preview: null, warnings: [], explanation: '请提供教室、日期以及开始和结束时间。', clarification: { reason: 'room_schedule', question: '请提供教室、日期以及开始和结束时间。', choices: [] }, activity: [] };
  const { panel, requests } = await openFixture(page, [clarification], false);
  await panel.getByRole('button', { name: 'Find a room', exact: true }).click();
  await expect(panel.getByText('Ask when a room is free, or search by dates and seat count.', { exact: true })).toBeVisible();
  await expect(panel.getByLabel('Your request', { exact: true })).toHaveAttribute('placeholder', 'When is SN011 next free for 30 minutes?');
  await expect(panel.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  expect(requests).toHaveLength(0);
  await panel.getByLabel('Your request', { exact: true }).fill('SN011');
  await panel.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(panel).toContainText('请提供教室、日期');
  await expect(panel).not.toContainText('Choose a term');
  expect(requests).toHaveLength(1);
  expect(requests[0].message).toBe('Check room availability for: SN011');
});
