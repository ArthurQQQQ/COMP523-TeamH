import { test, expect, type Page } from '@playwright/test';

// Fictional HTTP evidence exercises presentation, never a live-source certification.
async function controlledAssistant(page: Page, model = true) {
  await page.route('**/api/planning/assistant', route => route.fulfill({ json: route.request().method() === 'GET'
    ? { mode: model ? 'model' : 'tools', model: model ? 'test/controlled-transport-not-live' : null }
    : { status: 'DRAFT', mode: 'tools', preview: null, warnings: ['Fictional capacity review note'],
      explanation: 'FB009 has a recorded conflict.\n\nFull fictional evidence explanation.',
      activity: [{ tool: 'query_room_availability', status: 'complete' }], availability: {
        query: { room: 'FB009', date: '2031-04-08', startMinute: 780, endMinute: 840, requireLive: false },
        generatedAt: '2031-04-07T15:00:00Z', status: 'busy', requiresLiveRecheck: true,
        source: { kind: 'snapshot', name: 'Fictional observation', method: 'browser_observation', capturedAt: '2031-04-07T14:00:00Z', sha256: 'a'.repeat(64), url: null },
        room: { name: 'FB009', sourceName: 'Fictional FB009', sourceSpaceId: 'example42', sourceCapacity: 80, configuredCapacity: 60 },
        coverage: { status: 'unknown', from: '2031-04-08', to: '2031-04-08', startMinute: 0, endMinute: 1440, requestedIncluded: true, reason: 'partial_snapshot' },
        conflicts: [{ id: 'example-conflict', date: '2031-04-08', startMinute: 795, endMinute: 825, eventStartMinute: 795, eventEndMinute: 825, label: 'Fictional review meeting', visibility: 'visible', status: 'Confirmed', reference: null }],
        omittedConflicts: 0, reason: 'snapshot_overlap', warnings: [],
      } } }));
}

test('the primary home shows Calendar first and retains Assistant jobs under the second tab', async ({ page }) => {
  await controlledAssistant(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Room calendar', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Room schedule', exact: true })).toBeVisible();
  const navigation = page.getByRole('navigation', { name: 'Workspace navigation', exact: true });
  await expect(navigation.getByRole('link')).toHaveText(['Calendar', 'Assistant', 'Plan']);
  await expect(navigation.getByRole('link', { name: 'Calendar', exact: true })).toHaveAttribute('aria-current', 'page');
  await navigation.getByRole('link', { name: 'Assistant', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Scheduling assistant', level: 1 })).toHaveText('How can I help?');
  const panel = page.getByLabel('Agent workspace', { exact: true });
  await expect(panel.locator('.assistant-prompts > button')).toHaveCount(4);
  await expect(panel.getByRole('button', { name: 'New conversation', exact: true })).toBeHidden();
  for (const name of ['Find a room', 'Find a course', 'Explain a conflict', 'Plan rooms']) await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Courses', exact: true })).toBeHidden();
  await page.getByRole('navigation', { name: 'Workspace navigation', exact: true }).getByText('More', { exact: true }).click();
  await page.getByRole('link', { name: 'Courses', exact: true }).click();
  await expect(page).toHaveURL(/#courses$/);
  await page.getByRole('link', { name: 'Assistant', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Scheduling assistant', level: 1 })).toBeVisible();
});

test('the server-rendered desktop home keeps Calendar active beside the Agent before hydration', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Room calendar', level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Room schedule', exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Workspace navigation', exact: true }).getByRole('link', { name: 'Calendar', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('#semester-planning')).toBeHidden();
    await expect(page.locator('#courses')).toBeHidden();
    await expect(page.getByRole('complementary', { name: 'Agent workspace', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Scheduling assistant', level: 1 })).toBeVisible();
  } finally { await context.close(); }
});

test('one Details disclosure preserves provenance without repeating it in the answer', async ({ page }) => {
  await controlledAssistant(page);
  await page.goto('/#assistant');
  const panel = page.getByLabel('Agent workspace', { exact: true });
  await expect(panel).toContainText('AI configured');
  await panel.getByLabel('Your request', { exact: true }).fill('Check FB009 on 2031-04-08, 13:00–14:00.');
  await panel.getByRole('button', { name: 'Send', exact: true }).click();
  const card = panel.getByRole('region', { name: 'Room availability evidence', exact: true });
  await expect(card).toContainText('Busy in snapshot');
  await expect(card).toContainText('Fictional review meeting');
  await expect(card).toContainText(/live recheck required/i);
  await expect(card.locator('time[datetime="2031-04-07T14:00:00Z"]')).toBeHidden();
  await expect(panel.getByText('Fictional capacity review note', { exact: true })).toBeHidden();
  await expect(panel.locator('.assistant-answer details')).toHaveCount(1);
  await card.getByText('Details', { exact: true }).click();
  await expect(card.locator('time[datetime="2031-04-07T14:00:00Z"]')).toBeVisible();
  await expect(card).toContainText('Capacity');
  await expect(card).toContainText('80');
  await expect(panel.getByText('Fictional capacity review note', { exact: true })).toBeVisible();
  await expect(card).toContainText('Check room availability');
  await expect(card).toContainText('Full fictional evidence explanation');
});

test('mobile primary actions and More stay reachable without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await controlledAssistant(page, false);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Room calendar', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Assistant', exact: true }).click();
  const panel = page.getByLabel('Agent workspace', { exact: true });
  await expect(panel.getByRole('button', { name: 'Find a room', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Find a room', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await panel.getByLabel('Your request', { exact: true }).fill('SN011, 2031-04-08, 13:00–14:00');
  await expect(panel.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  const more = page.getByRole('navigation', { name: 'Workspace navigation', exact: true }).getByText('More', { exact: true });
  await expect(more).toBeInViewport();
  await more.click();
  const data = page.getByRole('link', { name: 'Courses', exact: true });
  await expect(data).toBeInViewport();
  await data.click();
  await expect(page).toHaveURL(/#courses$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});


test('tablet width exposes one navigation and keeps the composer within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await controlledAssistant(page);
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Workspace navigation', exact: true })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Room calendar', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Assistant', exact: true }).click();
  await expect(page.getByLabel('Your request', { exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test('desktop source evidence paints above the composer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await controlledAssistant(page);
  await page.goto('/#assistant');
  const navigation = page.getByRole('navigation', { name: 'Workspace navigation', exact: true });
  await navigation.getByText('More', { exact: true }).click();
  await navigation.getByText('Data sources', { exact: true }).click();
  const popup = navigation.locator('.source-details > div');
  await expect(popup).toBeVisible();
  const hit = await popup.evaluate(element => {
    const panel = element.getBoundingClientRect();
    const composer = document.querySelector('.assistant-composer')!.getBoundingClientRect();
    const left = Math.max(panel.left, composer.left), right = Math.min(panel.right, composer.right);
    const top = Math.max(panel.top, composer.top), bottom = Math.min(panel.bottom, composer.bottom);
    const overlaps = right > left && bottom > top;
    return { overlaps, panelOnTop: overlaps && element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)) };
  });
  expect(hit.overlaps).toBe(true);
  expect(hit.panelOnTop).toBe(true);
});

test('mobile navigation and browser history dismiss More', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await controlledAssistant(page);
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Workspace navigation', exact: true });
  for (const destination of ['Calendar', 'Plan', 'Assistant']) {
    await navigation.getByText('More', { exact: true }).click();
    await navigation.getByRole('link', { name: destination, exact: true }).click();
    await expect(page.locator('.workspace-more[open]')).toHaveCount(0);
  }
  await navigation.getByText('More', { exact: true }).click();
  await page.goBack();
  await expect(page).toHaveURL(/#semester-planning$/);
  await expect(page.locator('.workspace-more[open]')).toHaveCount(0);
  await navigation.getByText('More', { exact: true }).click();
  await page.getByRole('link', { name: 'ScheduleSync', exact: true }).click();
  await expect(page.locator('.workspace-more[open]')).toHaveCount(0);
  await expect(page).toHaveURL(/#schedule$/);
  await expect(page.getByRole('heading', { name: 'Room calendar', level: 1 })).toBeVisible();
});

test('tools-mode starters open conflict and single-course planning, with CSV under More tools', async ({ page }) => {
  await controlledAssistant(page, false);
  if (process.env.COMP523_E2E_DEMO_ACCOUNTS === '1') {
    await page.goto('/demo');
    await page.getByRole('button', { name: 'Continue as demo administrator', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Room calendar', level: 1 })).toBeVisible();
  }
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Room calendar', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Assistant', exact: true }).click();
  const panel = page.getByLabel('Agent workspace', { exact: true });
  await expect(panel.getByRole('button', { name: 'Check connection', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Explain a conflict', exact: true }).click();
  await panel.getByLabel('Your request', { exact: true }).fill('COMP 301-001');
  await expect(panel.getByRole('button', { name: 'Find conflicting course', exact: true })).toBeEnabled();
  await expect(panel.getByLabel('Assistant task', { exact: true })).toHaveValue('course-conflict');
  await panel.getByLabel('Assistant task', { exact: true }).selectOption('chat');
  await panel.getByRole('button', { name: 'Plan rooms', exact: true }).click();
  await panel.getByRole('button', { name: 'Use example', exact: true }).click();
  await expect(panel.getByLabel('Your request', { exact: true })).toHaveValue(/Find the best room for COMP 541/);
  await expect(panel.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await panel.getByText('More tools', { exact: true }).click();
  await panel.getByRole('button', { name: 'Add course requests' }).click();
  await expect(panel.getByLabel('Course requests CSV', { exact: true })).toBeVisible();
  await expect(panel.getByLabel('Course requests CSV', { exact: true })).toBeFocused();
  await expect(panel.getByLabel('Assistant task', { exact: true })).toHaveValue('plan');
});
