import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";
import { AvailabilitySnapshotSchema } from "../src/lib/room-availability";

const casesPath = "/api/conflicts/cases";
const fixturePath = process.env.COMP523_E2E_HANDOFF_FILE;
const fixtureName = "Fictional scheduling handoff E2E";
const privateTitle = "HANDOFF_PRIVATE_TITLE";
const externalTitle = "HANDOFF_EXTERNAL_TITLE";
const detailMarkers = /HANDOFF_PRIVATE|HANDOFF_EXTERNAL|handoff-source-id/;

const availabilityFixture = () => AvailabilitySnapshotSchema.parse({
  version: 1, name: fixtureName, method: "browser_observation", sourceUrl: null,
  capturedAt: new Date().toISOString(), timezone: "America/New_York",
  scope: { from: "2031-04-08", to: "2031-04-08", startMinute: 360, endMinute: 1440, includesRequested: true, complete: false },
  rooms: [{ name: "SN011", sourceName: "Fictional SN011", sourceSpaceId: "handoff-source-id-room", capacity: 60 }],
  occurrences: [
    { id: "handoff-source-id-private", room: "SN011", date: "2031-04-08", startMinute: 540, endMinute: 570,
      eventStartMinute: 540, eventEndMinute: 570, label: privateTitle, visibility: "private", status: "HANDOFF_PRIVATE_STATUS", reference: "HANDOFF_PRIVATE_REFERENCE" },
    { id: "handoff-source-id-external", room: "SN011", date: "2031-04-08", startMinute: 555, endMinute: 585,
      eventStartMinute: 555, eventEndMinute: 585, label: externalTitle, visibility: "visible", status: "HANDOFF_EXTERNAL_STATUS", reference: "HANDOFF_EXTERNAL_REFERENCE" },
  ],
});

test.describe("real faculty-to-administrator scheduling requests", () => {
  test.skip(!fixturePath || process.env.COMP523_E2E_ROLE_ACCOUNTS !== "1", "Requires an isolated fictional two-account demo and an explicitly named handoff availability fixture.");

  test.beforeAll(async () => {
    if (!fixturePath || !isAbsolute(fixturePath) || !/^comp523-e2e-handoff-[a-f0-9]{8}\.json$/.test(basename(fixturePath))) {
      throw new Error("Use a dedicated comp523-e2e-handoff-xxxxxxxx.json availability fixture.");
    }
    const fixture = availabilityFixture();
    try { await writeFile(fixturePath, JSON.stringify(fixture), { flag: "wx" }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const previous = AvailabilitySnapshotSchema.parse(JSON.parse(await readFile(fixturePath, "utf8")));
      if (previous.name !== fixtureName || previous.occurrences[0]?.label !== privateTitle || previous.occurrences[1]?.label !== externalTitle) {
        throw new Error("The existing availability file is not owned by this test.");
      }
    }
  });

  async function login(page: Page, account: "faculty" | "administrator") {
    await page.goto("/demo");
    const chooser = page.getByRole("region", { name: "Demo account selection" });
    await expect(chooser).toBeVisible();
    await chooser.getByRole("button", { name: `Continue as demo ${account}`, exact: true }).click();
    await expect(page.getByText(`${account === "faculty" ? "Faculty" : "Administrator"} · Demo`, { exact: true })).toBeVisible();
    await expect(page.locator("#assistant .assistant-connection-label")).toHaveText("Tools mode");
  }

  async function ask(page: Page, message: string) {
    const assistant = page.getByLabel("Agent workspace", { exact: true });
    await assistant.getByLabel("Your request", { exact: true }).fill(message);
    const pending = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/planning/assistant" && response.request().method() === "POST");
    await assistant.getByRole("button", { name: "Send", exact: true }).click();
    const response = await pending;
    expect(response.ok()).toBe(true);
    return { assistant, answer: await response.json(), sent: response.request().postDataJSON() };
  }

  async function openAvailability(page: Page, date: string) {
    await page.goto("/#assistant");
    await page.getByRole("button", { name: "Find a room", exact: true }).click();
    return ask(page, `查SN011在${date} 09:00–10:00的快照占用`);
  }

  async function activeSchedule(client: APIRequestContext) {
    const response = await client.get("/api/schedule");
    expect(response.ok()).toBe(true);
    const data = await response.json();
    return { meetings: data.meetings, reservations: data.reservations };
  }

  test("a faculty member sees safe conflict details, previews and sends a short report that an administrator resolves", async ({ page, browser, baseURL, request }) => {
    await login(page, "faculty");
    const admin = await browser.newContext({ baseURL });
    try {
      const adminPage = await admin.newPage();
      await login(adminPage, "administrator");
      const initial = await activeSchedule(admin.request);
      const facultyRequest = page.context().request;
      const { assistant, answer } = await openAvailability(page, "2031-04-08");
      expect(answer.mode).toBe("tools");
      expect(answer.availability).toMatchObject({ status: "busy", query: { room: "SN011", date: "2031-04-08" } });
      expect(JSON.stringify(answer)).not.toMatch(detailMarkers);
      const evidence = assistant.getByRole("region", { name: "Room availability evidence", exact: true });
      await expect(evidence).toContainText(/09:00[–-]09:30/);
      await expect(evidence).not.toContainText(detailMarkers);
      const followUp = await ask(page, "改查09:15–09:45");
      expect(followUp.answer.availability).toMatchObject({ status: "busy", query: { room: "SN011", date: "2031-04-08", startMinute: 555, endMinute: 585 } });
      expect(JSON.stringify(followUp.sent.history)).not.toMatch(detailMarkers);

      const readCases = async () => {
        const list = await admin.request.get(casesPath);
        expect(list.ok()).toBe(true);
        return (await list.json()).cases as { id: string }[];
      };
      const beforePreview = await readCases();
      await assistant.getByRole("button", { name: "Preview report", exact: true }).last().click();
      await expect(assistant.getByRole("heading", { name: "Report for scheduling staff", exact: true })).toBeVisible();
      const preview = assistant.getByRole("region", { name: "Report for scheduling staff", exact: true });
      await expect(preview).toContainText("SN011 · 2031-04-08");
      expect((await readCases()).map(({ id }) => id).sort()).toEqual(beforePreview.map(({ id }) => id).sort());
      const note = `A projector is required (${randomUUID().slice(0, 8)}).`;
      await assistant.getByLabel(/Note for staff/).fill(note);

      const submission = page.waitForResponse((response) => {
        if (new URL(response.url()).pathname !== casesPath || response.request().method() !== "POST") return false;
        return response.request().postDataJSON().mode === "submit";
      });
      await assistant.getByRole("button", { name: "Send to scheduling staff", exact: true }).click();
      const response = await submission;
      expect(response.ok()).toBe(true);
      const receipt = await response.json();
      expect(receipt).toMatchObject({ id: expect.any(String), status: "OPEN", report: { subject: expect.stringContaining("SN011"), issue: expect.stringMatching(/busy|overlap|occup|block/i), requestedAction: expect.any(String), note } });
      const sent = response.request().postDataJSON();
      expect(sent).toMatchObject({ subject: { kind: "room", room: "SN011", date: "2031-04-08", startMinute: 555, endMinute: 585 }, note });
      for (const field of ["history", "transcript", "messages", "report", "conflicts", "requestedBy"]) expect(sent).not.toHaveProperty(field);
      expect(JSON.stringify(receipt)).not.toMatch(detailMarkers);

      const duplicate = await facultyRequest.post(casesPath, { data: sent });
      expect(duplicate.ok()).toBe(true);
      expect(await duplicate.json()).toMatchObject({ id: receipt.id, reused: true });
      expect((await readCases()).filter(({ id }) => id === receipt.id)).toHaveLength(1);
      expect((await facultyRequest.patch(casesPath, { data: { id: receipt.id, status: "RESOLVED" } })).status()).toBe(403);
      expect([401, 403]).toContain((await request.get(casesPath)).status());

      await adminPage.goto("/planner");
      const queue = adminPage.getByRole("region", { name: "Scheduling requests", exact: true });
      const card = queue.getByRole("article", { name: receipt.report.subject, exact: true }).filter({ hasText: note });
      await expect(card).toBeVisible();
      await expect(card).toContainText(receipt.report.issue);
      await expect(card).toContainText(receipt.report.requestedAction);
      await expect(card).not.toContainText(detailMarkers);
      const staffNote = "Staff-only scheduling follow-up.";
      await card.getByLabel(/Staff resolution note/).fill(staffNote);
      const resolving = adminPage.waitForResponse((event) => new URL(event.url()).pathname === casesPath && event.request().method() === "PATCH");
      await card.getByRole("button", { name: "Mark resolved", exact: true }).click();
      const resolved = await resolving;
      expect(resolved.ok()).toBe(true);
      await expect(card).toContainText(staffNote);
      const own = await facultyRequest.get(casesPath);
      expect(own.ok()).toBe(true);
      const ownCase = (await own.json()).cases.find((row: { id: string }) => row.id === receipt.id);
      expect(ownCase).toMatchObject({ status: "RESOLVED" });
      expect(ownCase).not.toHaveProperty("requestedBy");
      expect(ownCase).not.toHaveProperty("resolutionNote");
      await assistant.getByText("Your scheduling requests", { exact: true }).click();
      const ownCard = assistant.getByRole("article", { name: receipt.report.subject, exact: true }).filter({ hasText: note });
      await expect(ownCard).toContainText("Resolved");
      await expect(ownCard).not.toContainText(staffNote);
      expect(await activeSchedule(admin.request)).toEqual(initial);
    } finally { await admin.close(); }
  });

  test("a date outside source coverage can be reported as a request to verify availability", async ({ page }) => {
    await login(page, "faculty");
    const { assistant, answer } = await openAvailability(page, "2031-04-09");
    expect(answer.availability).toMatchObject({ status: "unknown", reason: "outside_snapshot_scope" });
    await expect(assistant.getByRole("region", { name: "Room availability evidence", exact: true })).toContainText("Availability unverified");
    const previewing = page.waitForResponse((response) => new URL(response.url()).pathname === casesPath && response.request().method() === "POST" && response.request().postDataJSON().mode === "preview");
    await assistant.getByRole("button", { name: "Preview report", exact: true }).click();
    const preview = await previewing;
    expect(preview.ok()).toBe(true);
    const { report } = await preview.json();
    expect(report.issue).toMatch(/could not be verified|unverified/i);
    expect(report.requestedAction).toMatch(/verify/i);
    expect(report.issue).not.toMatch(/busy|overlap|occup|block/i);
    await expect(assistant.getByRole("heading", { name: "Report for scheduling staff", exact: true })).toBeVisible();
    await expect(assistant).toContainText(report.issue);
  });

  test("opens a prefilled booking for an available recorded slot and waits for faculty confirmation", async ({ page }) => {
    await login(page, "faculty");
    const before = await activeSchedule(page.context().request);
    await page.goto("/#assistant");
    const { assistant, answer } = await ask(page, "查SN011在2031-04-08 10:00–10:30的快照占用");
    expect(answer.availability.status).toBe("no_conflict_in_snapshot");
    await assistant.getByRole("link", { name: "Open booking form", exact: true }).click();
    const booking = page.getByRole("dialog", { name: "Reserve a room", exact: true });
    await expect(booking).toBeVisible();
    await expect(booking.getByLabel("Room").locator("option:checked")).toContainText("SN011");
    await expect(booking.getByLabel("Date", { exact: true })).toHaveValue("2031-04-08");
    await expect(booking.getByLabel("Start", { exact: true })).toHaveValue("10:00");
    await expect(booking.getByLabel("End", { exact: true })).toHaveValue("10:30");
    await expect(booking.getByLabel("Title", { exact: true })).toHaveValue("");
    expect(await activeSchedule(page.context().request)).toEqual(before);
  });

  test("a course room-change report reaches the calendar conflict resolution dialog", async ({ page, browser, baseURL }) => {
    await login(page, "faculty");
    const admin = await browser.newContext({ baseURL });
    try {
      const adminPage = await admin.newPage();
      await login(adminPage, "administrator");
      const initial = await activeSchedule(admin.request);
      await page.goto("/#assistant");
      const assistant = page.getByLabel("Agent workspace", { exact: true });
      await assistant.getByRole("button", { name: "Explain a conflict", exact: true }).click();
      await assistant.getByLabel("Your request", { exact: true }).fill("COMP 301-001");
      await assistant.getByLabel("Assistant search term", { exact: true }).fill("2026FA");
      await assistant.getByRole("button", { name: "Find conflicting course", exact: true }).click();
      const alternatives = assistant.getByRole("region", { name: "Same-time room alternatives", exact: true });
      await expect(alternatives).toContainText("32 affected dates");
      await expect(alternatives.getByRole("radio", { name: /^SN014\b/ })).toBeChecked();
      await expect(assistant).not.toContainText("COMP 550-001");
      await alternatives.getByRole("button", { name: "Preview report", exact: true }).click();
      await expect(alternatives.getByRole("heading", { name: "Report for scheduling staff", exact: true })).toBeVisible();
      await expect(alternatives).toContainText("Keep class times and verify SN014 as a replacement.");
      const note = `Keep the original class time (${randomUUID().slice(0, 8)}).`;
      await alternatives.getByLabel(/Note for staff/).fill(note);
      const submission = page.waitForResponse((response) => new URL(response.url()).pathname === casesPath && response.request().method() === "POST" && response.request().postDataJSON().mode === "submit");
      await alternatives.getByRole("button", { name: "Send to scheduling staff", exact: true }).click();
      const response = await submission;
      expect(response.ok()).toBe(true);
      const receipt = await response.json();

      await adminPage.goto("/planner");
      const queue = adminPage.getByRole("region", { name: "Scheduling requests", exact: true });
      const card = queue.getByRole("article", { name: receipt.report.subject, exact: true }).filter({ hasText: note });
      await card.getByRole("link", { name: "Open conflict resolution", exact: true }).click();
      const dialog = adminPage.getByRole("dialog", { name: "Conflict in SN011", exact: true });
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText("Faculty report");
      await expect(dialog).toContainText(receipt.report.issue);
      await expect(dialog).toContainText(receipt.report.requestedAction);
      await expect(dialog).toContainText(note);
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await adminPage.goto("/planner#scheduling-requests");
      await card.getByRole("button", { name: "Mark resolved", exact: true }).click();
      await expect(card).toContainText("Resolved");
      await expect(card.getByRole("button", { name: "Mark resolved", exact: true })).toHaveCount(0);
      expect(await activeSchedule(admin.request)).toEqual(initial);
    } finally { await admin.close(); }
  });
});
