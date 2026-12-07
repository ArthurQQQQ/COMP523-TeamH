import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";

const calendarPath = process.env.COMP523_E2E_CALENDAR_MOCK_PATH;
const syncApi = "/api/planner/calendar";
const roomHold = "FB007 · 2026-11-10 · 4:00 PM–4:45 PM";

async function mockCalendar() {
  try { return await readFile(calendarPath!, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return null;
  }
}

async function signIn(page: Page) {
  await page.goto("/demo");
  await page.getByRole("button", { name: "Continue as demo administrator", exact: true }).click();
  await expect(page.getByText("Administrator · Demo", { exact: true })).toBeVisible();
}

test("publishes courses and source room holds only after preview on the mapped demo calendars", async ({ page, browser, baseURL }, info) => {
  test.skip(!calendarPath || info.project.name !== "chromium", "Requires a fresh dedicated Chromium client-demo database and explicit mock calendar fixture.");
  if (!isAbsolute(calendarPath!) || basename(calendarPath!) !== "google-calendar.json") throw new Error("Supply the isolated demo's absolute mock Google Calendar path.");
  const untouched = await mockCalendar();
  expect(untouched ?? "").not.toContain("25Live room hold");
  const faculty = await browser.newContext({ baseURL });
  try {
    const facultyPage = await faculty.newPage();
    await facultyPage.goto("/demo");
    await facultyPage.getByRole("button", { name: "Continue as demo faculty", exact: true }).click();
    await expect(facultyPage.getByText("Faculty · Demo", { exact: true })).toBeVisible();
    const denied = await faculty.request.post(syncApi, { data: { term: "2026FA", includeRoomHolds: true } });
    expect(denied.status()).toBe(403);
    expect(await mockCalendar()).toBe(untouched);
  } finally { await faculty.close(); }
  await signIn(page);
  await page.goto("/planner?term=2026FA");
  await page.getByRole("button", { name: "Update Google Calendar…", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const include = dialog.getByRole("checkbox", { name: "Include 25Live room holds" });
  await expect(include).not.toBeChecked();
  const requestFor = (preview: boolean) => page.waitForResponse((res) => {
    if (new URL(res.url()).pathname !== syncApi || res.request().method() !== "POST") return false;
    const body = res.request().postDataJSON();
    return Boolean(body.dryRun) === preview && body.includeRoomHolds === true;
  });
  const previewRequest = requestFor(true);
  await include.check();
  const preview = await previewRequest;
  expect(preview.ok()).toBe(true);
  expect(await preview.json()).toMatchObject({ mode: "mock", checked: expect.any(Number), roomHolds: { checked: 1, created: [roomHold] } });
  await expect(dialog).toContainText(roomHold);
  await expect(dialog).not.toContainText("Demo workshop room hold");
  await expect(dialog.getByText(/COMP 301-001.*uncertain identity/u)).toBeVisible();
  expect(await mockCalendar()).toBe(untouched);
  await page.screenshot({ path: info.outputPath("room-calendars-preview.png") });

  const confirm = requestFor(false);
  await dialog.getByRole("button", { name: /^Apply \d+ change\(s\)$/u }).click();
  const applied = await confirm;
  expect(applied.ok()).toBe(true);
  expect(await applied.json()).toMatchObject({ mode: "mock", created: expect.arrayContaining(["COMP 523-001"]), roomHolds: { checked: 1, created: [roomHold] } });
  await expect(dialog).toBeHidden();
  await page.screenshot({ path: info.outputPath("room-calendars-applied.png") });

  const file = await mockCalendar();
  expect(file).not.toBeNull();
  const events: Array<{ id: string; calendarId: string; summary: string; location?: string }> = JSON.parse(file!);
  expect(events.filter(event => event.summary === "25Live room hold")).toEqual([
    expect.objectContaining({ id: expect.stringMatching(/^ss25live/u), calendarId: "fb007@mock.calendar", location: "FB007" }),
  ]);
  expect(events).toContainEqual(expect.objectContaining({ calendarId: "sn011@mock.calendar", summary: expect.stringMatching(/^COMP 523-001\b/u) }));
  expect(events).toContainEqual(expect.objectContaining({ id: "gcal-dept-comp455", calendarId: "fb007@mock.calendar" }));

  const second = await page.request.post(syncApi, { data: { term: "2026FA", includeRoomHolds: true } });
  expect(second.ok()).toBe(true);
  expect(await second.json()).toMatchObject({ created: [], roomHolds: { created: [], updated: [], unchanged: 1 } });
  const pull = await page.request.post("/api/sync/google", { data: { direction: "pull" } });
  expect(pull.ok()).toBe(true);
  const schedule = await page.request.get("/api/schedule");
  expect(schedule.ok()).toBe(true);
  const snapshot = await schedule.json();
  const matching = snapshot.reservations.filter((entry: { title: string }) => /(?:25Live|workshop) room hold/u.test(entry.title));
  expect(matching).toEqual([expect.objectContaining({ title: "Demo workshop room hold", source: "TWENTYFIVE_LIVE" })]);
  expect(await mockCalendar()).toBe(file);
});
