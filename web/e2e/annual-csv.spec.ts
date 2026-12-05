import { test, expect, type Page } from "@playwright/test";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";

const path = "/api/imports/annual-csv";
const header = "Event Name,Day,Setup,Event Start,Event End,Takedown,Location,Exp. Head Count,Reg. Head Count,Event Title,Event Type,Organization";
const csv = (name = "Fictional yearly upload", year = 2026, classNumber = "7654321", subject = "COMP") => `${header}\n${subject} 790 901 ${classNumber} 2${String(year).slice(-2)}9,11/2/${year},,7:00 AM,7:50 AM,,SN-FB009,20,20,${name},Class,Computer Science\n`;
const upload = (contents = csv(), name = "fictional-annual.csv") => ({ name, mimeType: "text/csv", buffer: Buffer.from(contents) });
const summary = { year: 2026, filename: "fictional-annual.csv", rows: 1, courses: 1, bookings: 0, rooms: 1, terms: ["2026FA"], from: "2026-11-02", to: "2026-11-02", omittedRows: 0, notes: ["Only observed dates are included."] };
const preview = { kind: "preview", digest: "a".repeat(64), summary };
async function openPanel(page: Page) {
  await page.goto("/#courses");
  await page.getByText("Yearly CSV import", { exact: true }).click();
  return page.getByLabel("Yearly CSV import workspace");
}

// Controlled responses isolate the client's stale-file protection from database imports.
test("annual CSV changes invalidate a reviewed preview and stale responses cannot restore it", async ({ page }) => {
  let finish: (() => void) | undefined;
  let started = false;
  await page.route(`**${path}`, async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { imports: [], limit: 20 } });
    started = true;
    await new Promise<void>((resolve) => { finish = resolve; });
    await route.fulfill({ json: preview }).catch(() => {});
  });
  const panel = await openPanel(page);
  await panel.getByLabel("CSV calendar year").fill("2026");
  await panel.getByLabel("Annual CSV file").setInputFiles(upload());
  await panel.getByRole("button", { name: "Preview CSV", exact: true }).click();
  await expect.poll(() => started).toBe(true);
  await panel.getByLabel("CSV calendar year").fill("2025");
  finish?.();
  await expect(panel.getByRole("button", { name: "Import reviewed CSV" })).toBeHidden();
  await expect(panel.getByLabel("Annual CSV preview")).toBeHidden();
  await page.unroute(`**${path}`);
  await page.route(`**${path}`, (route) => route.fulfill({ json: route.request().method() === "GET" ? { imports: [], limit: 20 } : preview }));
  await panel.getByLabel("CSV calendar year").fill("2026");
  await panel.getByRole("button", { name: "Preview CSV", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Import reviewed CSV" })).toBeVisible();
  await panel.getByLabel("Annual CSV file").setInputFiles(upload(csv("Another fictional source"), "revised.csv"));
  await expect(panel.getByRole("button", { name: "Import reviewed CSV" })).toBeHidden();
});

test("changing the year while the file is being read preserves the selected CSV", async ({ page }) => {
  await page.route(`**${path}`, (route) => route.fulfill({ json: route.request().method() === "GET" ? { imports: [], limit: 20 } : { ...preview, summary: { ...summary, year: 2025 } } }));
  const panel = await openPanel(page);
  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer;
    const state = window as unknown as { resumeAnnualCsvRead?: () => void };
    File.prototype.arrayBuffer = function () {
      return new Promise<ArrayBuffer>((resolve, reject) => { state.resumeAnnualCsvRead = () => { void original.call(this).then(resolve, reject); }; });
    };
  });
  await panel.getByLabel("Annual CSV file").setInputFiles(upload(csv("Fictional pending read", 2025)));
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { resumeAnnualCsvRead?: () => void }).resumeAnnualCsvRead))).toBe(true);
  await panel.getByLabel("CSV calendar year").fill("2025");
  await page.evaluate(() => (window as unknown as { resumeAnnualCsvRead?: () => void }).resumeAnnualCsvRead?.());
  await expect(panel.getByRole("button", { name: "Preview CSV", exact: true })).toBeEnabled();
});

test("annual CSV validation keeps the chosen file available and fits a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(`**${path}`, (route) => route.fulfill({ status: route.request().method() === "GET" ? 200 : 400, json: route.request().method() === "GET" ? { imports: [], limit: 20 } : { error: "CSV row 2 belongs to 2026, not selected year 2025." } }));
  const panel = await openPanel(page);
  await panel.getByLabel("CSV calendar year").fill("2025");
  await panel.getByLabel("Annual CSV file").setInputFiles(upload());
  await panel.getByRole("button", { name: "Preview CSV", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("selected year 2025");
  await expect(panel.getByRole("button", { name: "Preview CSV", exact: true })).toBeEnabled();
  await expect(panel.getByRole("button", { name: "Import reviewed CSV" })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const controls = await panel.locator('input,button,a').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect()).filter((rect) => rect.width && rect.height).map((rect) => rect.height));
  expect(controls.every((height) => height >= 44)).toBe(true);
  await panel.getByLabel("Annual CSV file").setInputFiles({ name: "invalid.csv", mimeType: "text/csv", buffer: Buffer.from([0xff, 0xfe]) });
  await expect(panel.getByRole("alert")).toContainText("UTF-8");
  await expect(panel.getByRole("button", { name: "Preview CSV", exact: true })).toBeDisabled();
});

test("the reviewed import locks its inputs and asks for history review after a transport failure", async ({ page }) => {
  let finish: (() => void) | undefined;
  let historyReads = 0;
  await page.route(`**${path}`, async (route) => {
    if (route.request().method() === "GET") { historyReads++; return route.fulfill({ json: { imports: [], limit: 20 } }); }
    if (route.request().postDataJSON().action === "preview") return route.fulfill({ json: preview });
    await new Promise<void>((resolve) => { finish = resolve; });
    await route.abort("failed");
  });
  const panel = await openPanel(page);
  await panel.getByLabel("CSV calendar year").fill("2026");
  await panel.getByLabel("Annual CSV file").setInputFiles(upload());
  await panel.getByRole("button", { name: "Preview CSV", exact: true }).click();
  await panel.getByRole("button", { name: "Import reviewed CSV" }).click();
  await expect.poll(() => Boolean(finish)).toBe(true);
  await expect(panel.getByLabel("CSV calendar year")).toBeDisabled();
  await expect(panel.getByLabel("Annual CSV file")).toBeDisabled();
  await expect(panel.getByRole("button", { name: "Preview CSV", exact: true })).toBeDisabled();
  finish?.();
  await expect(panel.getByRole("alert")).toContainText("Check recent CSV imports before retrying");
  await expect(panel.getByLabel("Recent annual CSV imports")).toBeVisible();
  await expect.poll(() => historyReads).toBeGreaterThan(1);
  await expect(panel.getByLabel("CSV calendar year")).toBeEnabled();
});

test("annual CSV import persists source identities, prior years and local room edits on re-upload", async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const marker = randomUUID().slice(0, 8);
  const classNumber = String(randomInt(6_000_000, 9_000_000));
  const subject = [...randomBytes(5)].map((byte) => String.fromCharCode(65 + byte % 26)).join("");
  const contents = csv(`Fictional annual E2E ${marker}`, 2026, classNumber, subject);
  const oldContents = csv(`Fictional prior annual E2E ${marker}`, 2025, classNumber, subject);
  const oldPreview = await request.post(path, { data: { action: "preview", year: 2025, filename: `prior-${marker}.csv`, csv: oldContents } });
  expect(oldPreview.ok(), await oldPreview.text()).toBe(true);
  const oldDigest = (await oldPreview.json()).digest;
  const oldImport = await request.post(path, { data: { action: "import", year: 2025, filename: `prior-${marker}.csv`, csv: oldContents, previewDigest: oldDigest } });
  expect(oldImport.ok(), await oldImport.text()).toBe(true);
  const panel = await openPanel(page);
  await panel.getByLabel("CSV calendar year").fill("2026");
  await panel.getByLabel("Annual CSV file").setInputFiles(upload(contents, `annual-${marker}.csv`));
  await panel.getByRole("button", { name: "Preview CSV", exact: true }).click();
  await expect(panel.getByLabel("Annual CSV preview")).toContainText("2026-11-02");
  if (test.info().project.name === "chromium") {
    const artifacts = "/Users/arthur/Desktop/Codex-Traces/COMP523/2026-11-26-annual-csv";
    await mkdir(artifacts, { recursive: true });
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({ animations: "disabled", path: `${artifacts}/desktop-preview.png` });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ animations: "disabled", path: `${artifacts}/desktop-dark-preview.png` });
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await panel.evaluate((element) => { const top = element.parentElement!.getBoundingClientRect().top + window.scrollY; window.scrollTo({ top: Math.max(0, top - 16) }); });
    await page.screenshot({ animations: "disabled", path: `${artifacts}/mobile-preview.png` });
    await panel.getByRole("button", { name: "Import reviewed CSV" }).evaluate((element) => { window.scrollTo({ top: Math.max(0, element.getBoundingClientRect().top + window.scrollY - window.innerHeight / 2) }); });
    await page.screenshot({ animations: "disabled", path: `${artifacts}/mobile-import-review.png` });
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  const save = page.waitForResponse((response) => response.url().endsWith(path) && response.request().method() === "POST" && response.request().postDataJSON().action === "import");
  await panel.getByRole("button", { name: "Import reviewed CSV" }).click();
  const saved = await save;
  expect(saved.ok(), await saved.text()).toBe(true);
  await expect(panel.getByRole("status")).toContainText("CSV imported");
  const schedule = await (await request.get("/api/schedule")).json();
  const imported = schedule.meetings.find((meeting: { course: { classNumber: string; term: string } }) => meeting.course.classNumber === classNumber && meeting.course.term === "2026FA");
  expect(imported).toBeTruthy();
  const changed = await request.patch(`/api/meetings/${imported.id}`, { data: { roomId: null } });
  expect(changed.ok(), await changed.text()).toBe(true);
  await panel.getByRole("button", { name: "Preview CSV", exact: true }).click();
  await panel.getByRole("button", { name: "Import reviewed CSV" }).click();
  await expect(panel.getByRole("status")).toContainText("CSV imported");
  const after = await (await request.get("/api/schedule")).json();
  const current = after.meetings.filter((meeting: { course: { classNumber: string; term: string } }) => meeting.course.classNumber === classNumber && meeting.course.term === "2026FA");
  expect(current).toHaveLength(1);
  expect(current[0]).toMatchObject({ id: imported.id, roomId: null, source: "LOCAL" });
  expect(after.meetings.some((meeting: { course: { title: string } }) => meeting.course.title === `Fictional prior annual E2E ${marker}`)).toBe(true);
  await panel.getByText("Recent CSV imports", { exact: false }).click();
  await expect(panel.getByLabel("Recent annual CSV imports")).toContainText(`annual-${marker}.csv`);
  const history = await (await request.get(path)).json();
  expect(history.imports.find((item: { filename: string }) => item.filename === `annual-${marker}.csv`)).toMatchObject({ year: 2026, actorEmail: "demo@localhost.invalid" });
});
