import { openBatchRoomProposals } from "./workspace-helpers";
import { test, expect, type APIRequestContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { RoomEvaluationHistory, RoomEvaluationRecord } from "../src/lib/room-evaluations";
import type { RoomRecord } from "../src/lib/scheduling-records";
import type { SemesterPreview } from "../src/services/semester-planning";

test.skip(!process.env.COMP523_E2E_DATABASE_URL, "Requires explicit guarded disposable-database fixture setup.");

// These acceptance tests exercise existing forms, not new scheduling policy.
// Each attempt creates its own fictional room and retains its audit/observations.
// The explicit override must never fall back to the developer's DATABASE_URL.
async function ownFictionalRoom(request: APIRequestContext, info: TestInfo): Promise<RoomRecord> {
  const supplied = process.env.COMP523_E2E_DATABASE_URL;
  if (!supplied) throw new Error("Room-record acceptance requires an explicit disposable database URL.");
  const database = new URL(supplied);
  if (!["postgresql:", "postgres:"].includes(database.protocol) ||
      !["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) ||
      !database.pathname.endsWith("_demo") || database.port !== "55429" ||
      !/^\/comp523_fullcore_[a-zA-Z0-9_]+_demo$/.test(database.pathname)) {
    throw new Error("Room-record acceptance is restricted to the authorized loopback full-core demo database.");
  }
  const status = await request.get("/api/demo-status");
  expect(status.ok()).toBe(true);
  expect(await status.json()).toEqual({ demo: true });

  const marker = randomUUID();
  const client = new PrismaClient({ datasources: { db: { url: supplied } } });
  let created: RoomRecord;
  try {
    created = await client.$transaction(async (db) => {
      const room = await db.room.create({ data: {
        id: `room-records-e2e-${marker}`,
        name: `Fictional UI room ${info.project.name} ${marker}`,
        category: "Classroom", capacity: 0, features: [],
      } });
      await db.accessAudit.create({ data: {
        actorEmail: `room-records-e2e-${marker}@example.invalid`,
        action: "FICTIONAL_E2E_ROOM_CREATED",
        details: { roomId: room.id, purpose: "Existing room-record and observation form acceptance", fictional: true },
      } });
      return room;
    });
  } finally { await client.$disconnect(); }

  // Confirm that this HTTP server reads the intended test database before UI edits.
  const response = await request.get("/api/planning/records");
  expect(response.ok()).toBe(true);
  const records = await response.json() as { rooms: RoomRecord[] };
  expect(records.rooms.find((room) => room.id === created.id)).toMatchObject({ name: created.name, category: "Classroom", capacity: 0 });
  await info.attach("fictional-room-fixture", {
    body: JSON.stringify({ id: created.id, name: created.name, retainedInDisposableDatabase: true }, null, 2),
    contentType: "application/json",
  });
  return created;
}

async function openRoomRecords(page: Page, roomId: string): Promise<Locator> {
  await page.goto("/#courses");
  const summary = page.getByText("Instructor preferences, room records and history", { exact: true });
  const panel = page.locator("details.course-panel").filter({ has: summary });
  if (await panel.getAttribute("open") === null) await summary.click();
  await panel.getByLabel("Room to edit", { exact: true }).selectOption(roomId);
  await expect(panel.getByLabel("Recorded seats", { exact: true })).toBeVisible();
  return panel;
}

async function saveRoom(page: Page, panel: Locator, fields: { capacity: number; building: string; location: string; features: string[] }) {
  await panel.getByLabel("Recorded seats", { exact: true }).fill(String(fields.capacity));
  await panel.getByLabel("Building", { exact: true }).fill(fields.building);
  await panel.getByLabel("Location and travel notes", { exact: true }).fill(fields.location);
  await panel.getByLabel("Confirmed features, comma separated", { exact: true }).fill(fields.features.join(", "));
  const saved = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/planning/records" && response.request().method() === "PUT");
  await panel.getByRole("button", { name: "Save room", exact: true }).click();
  expect((await saved).ok()).toBe(true);
  await expect(panel.getByRole("status").filter({ hasText: "Scheduling record saved." })).toBeVisible();
}

async function draftForFeature(page: Page, feature: string): Promise<SemesterPreview> {
  await page.goto("/#semester-planning");
  await openBatchRoomProposals(page);
  await page.getByLabel("Course CSV", { exact: true }).fill([
    "id,title,enrollment,days,start,end,startDate,endDate,requiredFeatures",
    `fictional-room-request,Fictional room-record acceptance,24,M,09:00,09:50,2027-01-25,2027-01-25,${feature}`,
  ].join("\n"));
  const ready = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/planning/semester" && response.request().method() === "POST");
  await page.getByRole("button", { name: "Generate read-only draft", exact: true }).click();
  const response = await ready;
  expect(response.ok()).toBe(true);
  const draft = await response.json() as SemesterPreview;
  expect(draft.plan.status).toBe("DRAFT");
  expect(draft.plan.summary.requested).toBe(1);
  expect(draft.plan.requiresLiveRecheck).toBe(true);
  return draft;
}

async function ownEvaluationHistory(request: APIRequestContext, roomId: string): Promise<RoomEvaluationHistory> {
  const response = await request.get(`/api/planning/room-evaluations?roomId=${encodeURIComponent(roomId)}`);
  expect(response.ok()).toBe(true);
  return response.json();
}

async function saveObservation(page: Page, panel: Locator, button: "Record room observation" | "Save correction"): Promise<RoomEvaluationRecord> {
  const saved = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/planning/room-evaluations" && response.request().method() === "POST");
  await panel.getByRole("button", { name: button, exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const record = await response.json() as RoomEvaluationRecord;
  await expect(panel.getByRole("status").filter({ hasText: "Observation saved. Earlier versions remain in the history." })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Record room observation", exact: true })).toBeEnabled();
  return record;
}

test.describe("existing room-record and observation forms", () => {
  test.skip(!process.env.COMP523_E2E_DATABASE_URL, "Requires the explicitly authorized full-core disposable database; never uses an implicit database.");

  // Catches dropped metadata fields, nonpersistent form saves, or a planner that
  // ignores newly recorded capacity/equipment. No original inventory is edited.
  test("room metadata survives reload and changes actual draft eligibility", async ({ page, request }, info) => {
    const room = await ownFictionalRoom(request, info);
    const projector = `Fictional projector ${randomUUID()}`;
    const board = `Fictional board ${randomUUID()}`;
    const metadata = { capacity: 18, building: "Fictional acceptance building", location: "Fictional ground floor; no real travel claim", features: [projector] };
    let panel = await openRoomRecords(page, room.id);
    await saveRoom(page, panel, metadata);
    await page.reload();
    panel = await openRoomRecords(page, room.id);
    await expect(panel.getByLabel("Recorded seats", { exact: true })).toHaveValue("18");
    await expect(panel.getByLabel("Building", { exact: true })).toHaveValue(metadata.building);
    await expect(panel.getByLabel("Location and travel notes", { exact: true })).toHaveValue(metadata.location);
    await expect(panel.getByLabel("Confirmed features, comma separated", { exact: true })).toHaveValue(projector);
    const persisted = await (await request.get("/api/planning/records")).json() as { rooms: RoomRecord[] };
    expect(persisted.rooms.find((item) => item.id === room.id)).toMatchObject(metadata);

    const tooSmall = await draftForFeature(page, projector);
    expect(tooSmall.plan.summary).toEqual({ requested: 1, proposed: 0, unassigned: 1 });
    expect(tooSmall.plan.unassigned[0].request.id).toBe("fictional-room-request");
    expect(tooSmall.plan.unassigned[0].reasons.join(" ")).toContain("capacity and required features");

    panel = await openRoomRecords(page, room.id);
    await saveRoom(page, panel, { ...metadata, capacity: 32 });
    const fits = await draftForFeature(page, projector);
    expect(fits.plan.summary).toEqual({ requested: 1, proposed: 1, unassigned: 0 });
    expect(fits.plan.assignments[0].room).toMatchObject({ id: room.id, capacity: 32, building: metadata.building, location: metadata.location, features: [projector] });
    await expect(page.locator("#semester-planning").getByText(room.name, { exact: true }).first()).toBeVisible();

    const missingEquipment = await draftForFeature(page, board);
    expect(missingEquipment.plan.summary).toEqual({ requested: 1, proposed: 0, unassigned: 1 });
    panel = await openRoomRecords(page, room.id);
    await saveRoom(page, panel, { ...metadata, capacity: 32, features: [projector, board] });
    const equipped = await draftForFeature(page, board);
    expect(equipped.plan.assignments).toHaveLength(1);
    expect(equipped.plan.assignments[0].room.id).toBe(room.id);
    expect(equipped.plan.unassigned).toEqual([]);
    await info.attach("capacity-and-equipment-drafts", {
      body: JSON.stringify({ tooSmall, fits, missingEquipment, equipped }, null, 2), contentType: "application/json",
    });
  });

  // Catches an observation form that loses confirmation, fails to send a
  // correction link, counts old/unconfirmed scores, or omits prior export rows.
  test("observation and correction forms update current scores while exports retain every version", async ({ page, request }, info) => {
    const room = await ownFictionalRoom(request, info);
    const marker = randomUUID();
    const source = `Fictional UI observation ${marker}`;
    const note = `=FICTIONAL(${marker})`;
    expect((await ownEvaluationHistory(request, room.id)).evaluations).toEqual([]);
    await page.goto("/#courses");
    const summary = page.getByText("Room evaluations and history", { exact: true });
    await summary.click();
    const panel = page.locator("details.course-panel").filter({ has: summary });
    await panel.getByLabel("Room to evaluate", { exact: true }).selectOption(room.id);
    const stats = panel.getByRole("region", { name: "Confirmed room evaluation summary", exact: true });
    await expect(stats.getByText("Unrecorded", { exact: true })).toHaveCount(5);
    await panel.getByLabel("Room observation date", { exact: true }).fill("2026-11-01");
    await panel.getByLabel("Room evaluation term", { exact: true }).fill("2026FA");
    await panel.getByLabel("Room observation source", { exact: true }).fill(source);
    await panel.getByLabel("Overall room score", { exact: true }).selectOption("1");
    await panel.getByLabel("Room observation notes", { exact: true }).fill(note);
    await panel.getByLabel("Confirmed room observation", { exact: true }).check();
    const original = await saveObservation(page, panel, "Record room observation");
    await expect(stats).toContainText("1 confirmed · 0 unconfirmed");

    await panel.getByLabel("Observation to correct", { exact: true }).selectOption(original.id);
    await expect(panel.getByLabel("Room observation source", { exact: true })).toHaveValue(source);
    await expect(panel.getByLabel("Room observation notes", { exact: true })).toHaveValue(note);
    await expect(panel.getByLabel("Confirmed room observation", { exact: true })).toBeChecked();
    await panel.getByLabel("Overall room score", { exact: true }).selectOption("4");
    await panel.getByLabel("Equipment room score", { exact: true }).selectOption("5");
    await panel.getByLabel("Room observation source", { exact: true }).fill(`${source} corrected`);
    const corrected = await saveObservation(page, panel, "Save correction");

    await panel.getByLabel("Room observation date", { exact: true }).fill("2026-11-02");
    await panel.getByLabel("Room observation source", { exact: true }).fill(`${source} pending`);
    await panel.getByLabel("Overall room score", { exact: true }).selectOption("5");
    await panel.getByLabel("Confirmed room observation", { exact: true }).uncheck();
    const pending = await saveObservation(page, panel, "Record room observation");
    await expect(stats).toContainText("1 confirmed · 1 unconfirmed");
    await expect(stats).toContainText("1 corrections retained.");
    const score = (label: string) => stats.locator("dl > div").filter({ has: page.locator("dt").getByText(label, { exact: true }) }).locator("dd");
    await expect(score("Overall")).toHaveText("4 / 5");
    await expect(score("Equipment")).toHaveText("5 / 5");
    await expect(score("Acoustics")).toHaveText("Unrecorded");

    const retained = await ownEvaluationHistory(request, room.id);
    expect(retained.summaries).toHaveLength(1);
    expect(retained.summaries[0]).toMatchObject({ observations: 2, confirmed: 1, unconfirmed: 1, corrections: 1, averages: { overall: 4, equipment: 5, acoustics: null, layout: null, accessibility: null } });
    expect(retained.evaluations).toHaveLength(3);
    expect(retained.evaluations.find((item) => item.id === original.id)).toMatchObject({ overall: 1, confirmed: true, isCurrent: false, source, comment: note });
    expect(retained.evaluations.find((item) => item.id === corrected.id)).toMatchObject({ overall: 4, equipment: 5, confirmed: true, supersedesId: original.id, isCurrent: true });
    expect(retained.evaluations.find((item) => item.id === pending.id)).toMatchObject({ overall: 5, confirmed: false, isCurrent: true });
    await panel.getByText("Observation history (3)", { exact: true }).click();
    await expect(panel.getByText(`${source} · 2026FA`, { exact: true })).toBeVisible();
    await expect(panel.getByText(`${source} corrected · 2026FA`, { exact: true })).toBeVisible();
    await expect(panel.getByText(/Corrected version/)).toBeVisible();

    const csvReady = page.waitForEvent("download");
    await panel.getByRole("link", { name: "Export room history CSV", exact: true }).click();
    const csv = await readFile((await (await csvReady).path())!, "utf8");
    for (const record of [original, corrected, pending]) expect(csv).toContain(record.id);
    expect(csv).toContain(`'${note}`);
    expect(csv).toContain(`${source} corrected`);
    expect(csv).toContain("supersedes_id,is_current,scope,exported_at");
    await info.attach("complete-fictional-observation-history.csv", { body: csv, contentType: "text/csv" });

    const jsonReady = page.waitForEvent("download");
    await panel.getByRole("link", { name: "Export room history JSON", exact: true }).click();
    const json = await readFile((await (await jsonReady).path())!, "utf8");
    const exported = JSON.parse(json) as RoomEvaluationHistory;
    expect(exported.rooms).toEqual([{ id: room.id, name: room.name }]);
    expect(exported.evaluations).toHaveLength(3);
    expect(exported.evaluations.find((item) => item.id === corrected.id)).toMatchObject({ supersedesId: original.id, isCurrent: true });
    expect(exported.evaluations.find((item) => item.id === original.id)).toMatchObject({ isCurrent: false, comment: note });
    expect(exported.evaluations.find((item) => item.id === pending.id)).toMatchObject({ confirmed: false });
    await info.attach("complete-fictional-observation-history.json", { body: json, contentType: "application/json" });

    await page.reload();
    await page.getByText("Room evaluations and history", { exact: true }).click();
    await panel.getByLabel("Room to evaluate", { exact: true }).selectOption(room.id);
    await expect(stats).toContainText("1 confirmed · 1 unconfirmed");
    await expect(score("Overall")).toHaveText("4 / 5");
  });
});
