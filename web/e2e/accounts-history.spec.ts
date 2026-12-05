import { test, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { RoomEvaluationHistory } from "../src/lib/room-evaluations";
import type { TeachingHistoryResult } from "../src/services/teaching-history";

// Global setup requires a loopback mock server. These records are explicitly fictional,
// no email is sent, and no fabricated session/cookie substitutes for university sign-in.
interface AccessData {
  units: { id: string; name: string; school: string | null; active: boolean }[];
  grants: { id: string; email: string; role: string; unitId: string | null; instructorId: string | null; active: boolean; createdBy: string }[];
  audit: { action: string; actorEmail: string; targetEmail: string | null }[];
}
async function accessRecords(request: APIRequestContext): Promise<AccessData> {
  const response = await request.get("/api/admin/access");
  expect(response.ok()).toBe(true);
  return response.json();
}
async function evaluationRecords(request: APIRequestContext): Promise<RoomEvaluationHistory> {
  const response = await request.get("/api/planning/room-evaluations");
  expect(response.ok()).toBe(true);
  return response.json();
}
async function saveAccess(page: Page, panel: Locator, name: string) {
  const response = page.waitForResponse((candidate) => new URL(candidate.url()).pathname === "/api/admin/access" && candidate.request().method() === "PUT");
  await panel.getByRole("button", { name, exact: true }).click();
  expect((await response).ok()).toBe(true);
  await expect(panel.getByRole("button", { name, exact: true })).toBeEnabled();
}

test("administrator email grants and department changes persist with a server-owned audit", async ({ page, request }) => {
  const suffix = randomUUID();
  const name = `Fictional E2E Department ${suffix}`;
  const email = `comp523-e2e-${suffix}@unc.edu`;
  let unitId: string | null = null;
  let grantId: string | null = null;
  try {
    await page.goto("/#courses");
    await page.getByText("Email access and departments", { exact: true }).click();
    const panel = page.locator("details.course-panel").filter({ has: page.getByText("Email access and departments", { exact: true }) });
    await panel.getByText("Schools and departments", { exact: true }).click();
    await panel.getByLabel("Department name", { exact: true }).fill(name);
    await panel.getByLabel("School or college", { exact: true }).fill("Fictional E2E College");
    await saveAccess(page, panel, "Save department");
    const initial = await accessRecords(request);
    unitId = initial.units.find((unit) => unit.name === name)!.id;
    expect(unitId).toBeTruthy();

    await panel.getByLabel("University email", { exact: true }).fill(email);
    await panel.getByLabel("Account role", { exact: true }).selectOption("SCHEDULER");
    await panel.getByLabel("Account department", { exact: true }).selectOption(unitId);
    await saveAccess(page, panel, "Save email permissions");
    const created = (await accessRecords(request)).grants.find((grant) => grant.email === email)!;
    grantId = created.id;
    expect(created).toMatchObject({ role: "SCHEDULER", unitId, active: true });

    await expect(panel.getByLabel("University email", { exact: true })).toHaveValue(email);
    await expect(panel.getByLabel("University email", { exact: true })).toHaveAttribute("readonly", "");
    await panel.getByLabel("Account role", { exact: true }).selectOption("VIEWER");
    await saveAccess(page, panel, "Save email permissions");
    expect((await accessRecords(request)).grants.find((grant) => grant.id === grantId)?.role).toBe("VIEWER");
    await panel.getByLabel("Account enabled", { exact: true }).uncheck();
    await saveAccess(page, panel, "Save email permissions");
    const final = await accessRecords(request);
    expect(final.grants.find((grant) => grant.id === grantId)).toMatchObject({ email, role: "VIEWER", active: false });
    const audit = final.audit.filter((event) => event.targetEmail === email);
    expect(audit.map((event) => event.action)).toContain("ACCESS_CREATED");
    expect(audit.filter((event) => event.action === "ACCESS_UPDATED")).toHaveLength(2);
    expect(audit.every((event) => event.actorEmail === created.createdBy)).toBe(true);
    await panel.locator("summary").filter({ hasText: /^Access history \(/ }).click();
    await expect(panel.getByText(`ACCESS_CREATED · ${email}`, { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  } finally {
    // Revoke only this attempt's fictional grant and affiliation; retain the audit trail.
    if (grantId) {
      const response = await request.put("/api/admin/access", { data: { kind: "grant", id: grantId, email, role: "VIEWER", unitId, instructorId: null, active: false } });
      expect(response.ok()).toBe(true);
    }
    if (unitId) {
      const response = await request.put("/api/admin/access", { data: { kind: "unit", id: unitId, name, school: "Fictional E2E College", active: false } });
      expect(response.ok()).toBe(true);
    }
  }
});

test("access and observation APIs reject non-UNC accounts and client-selected audit identities", async ({ request }) => {
  const email = `comp523-spoof-${randomUUID()}@unc.edu`;
  const grant = { kind: "grant", email, role: "ADMIN", unitId: null, instructorId: null, active: true };
  const wrongDomain = await request.put("/api/admin/access", { data: { ...grant, email: `fictional-${randomUUID()}@example.invalid` } });
  expect(wrongDomain.status()).toBe(400);
  const forgedActor = await request.put("/api/admin/access", { data: { ...grant, actorEmail: "forged@unc.edu" } });
  expect(forgedActor.status()).toBe(400);
  expect((await accessRecords(request)).grants.some((record) => record.email === email)).toBe(false);
  const rooms = (await evaluationRecords(request)).rooms;
  const forgedObservation = await request.post("/api/planning/room-evaluations", { data: { roomId: rooms[0].id, observedOn: "2026-11-01", overall: 5, source: "Fictional rejected E2E request", recordedBy: "forged@unc.edu" } });
  expect(forgedObservation.status()).toBe(400);
});

test("confirmed room corrections replace statistics while full exports retain every observation", async ({ page, request }) => {
  const before = await evaluationRecords(request);
  const untouched = before.summaries.find((summary) => summary.observations === 0);
  const room = before.rooms.find((item) => item.id === untouched?.roomId) ?? before.rooms[0];
  const baseline = before.summaries.find((summary) => summary.roomId === room.id)!;
  if (baseline.observations === 0) expect(Object.values(baseline.averages).every((score) => score === null)).toBe(true);
  const suffix = randomUUID();
  const source = `Fictional E2E site observation ${suffix}`;
  const data = { roomId: room.id, observedOn: "2026-11-01", term: "2026FA", overall: 1, equipment: null, acoustics: null, layout: null, accessibility: null, confirmed: true, source, comment: `=FICTIONAL(${suffix})` };
  const create = await request.post("/api/planning/room-evaluations", { data });
  expect(create.status()).toBe(201);
  const original = await create.json() as { id: string };
  const update = await request.post("/api/planning/room-evaluations", { data: { ...data, overall: 4, equipment: 5, source: `${source} corrected`, supersedesId: original.id } });
  expect(update.status()).toBe(201);
  const corrected = await update.json() as { id: string };
  const unconfirmedResponse = await request.post("/api/planning/room-evaluations", { data: { ...data, overall: 5, confirmed: false, source: `${source} unconfirmed` } });
  expect(unconfirmedResponse.status()).toBe(201);
  const unconfirmed = await unconfirmedResponse.json() as { id: string };
  expect((await request.post("/api/planning/room-evaluations", { data: { ...data, supersedesId: original.id } })).status()).toBe(409);

  const after = await evaluationRecords(request);
  const summary = after.summaries.find((item) => item.roomId === room.id)!;
  expect(summary.confirmed).toBe(baseline.confirmed + 1);
  expect(summary.unconfirmed).toBe(baseline.unconfirmed + 1);
  expect(summary.corrections).toBe(baseline.corrections + 1);
  const previousScores = before.evaluations.filter((item) => item.roomId === room.id && item.isCurrent && item.confirmed).map((item) => item.overall);
  const expectedAverage = Math.round((previousScores.reduce((sum, score) => sum + score, 0) + 4) / (previousScores.length + 1) * 100) / 100;
  expect(summary.averages.overall).toBe(expectedAverage);
  expect(after.evaluations.find((item) => item.id === original.id)).toMatchObject({ overall: 1, isCurrent: false });
  expect(after.evaluations.find((item) => item.id === corrected.id)).toMatchObject({ overall: 4, supersedesId: original.id, isCurrent: true });

  await page.goto("/#courses");
  await page.getByText("Room evaluations and history", { exact: true }).click();
  const panel = page.locator("details.course-panel").filter({ has: page.getByText("Room evaluations and history", { exact: true }) });
  await panel.getByLabel("Room to evaluate", { exact: true }).selectOption(room.id);
  const stats = panel.getByRole("region", { name: "Confirmed room evaluation summary", exact: true });
  await expect(stats).toContainText(`${summary.confirmed} confirmed`);
  const overall = stats.locator("dl > div").filter({ has: page.locator("dt").getByText("Overall", { exact: true }) });
  await expect(overall.locator("dd")).toHaveText(`${expectedAverage} / 5`);
  const download = page.waitForEvent("download");
  await panel.getByRole("link", { name: "Export room history CSV", exact: true }).click();
  const file = await download;
  const csv = await readFile((await file.path())!, "utf8");
  expect(csv).toContain("supersedes_id,is_current,scope,exported_at");
  for (const id of [original.id, corrected.id, unconfirmed.id]) expect(csv).toContain(id);
  expect(csv).toContain(`'=FICTIONAL(${suffix})`);
  expect(csv).toContain(`${source} corrected`);
});

test("prior-course lookup requires exact special topics and returns verified instructor evidence", async ({ page, request }) => {
  const incomplete = await request.get("/api/planning/teaching-history?courseCode=COMP790&term=2027SP");
  expect(incomplete.status()).toBe(400);
  const suffix = randomUUID();
  const topic = `Fictional E2E topic ${suffix}`;
  const rooms = (await evaluationRecords(request)).rooms;
  const instructorResponse = await request.put("/api/planning/records", { data: { kind: "instructor", name: `Fictional E2E history ${suffix}`, email: `teaching-${suffix}@example.invalid`, preferredRoomIds: [], requiredFeatures: [] } });
  expect(instructorResponse.ok()).toBe(true);
  const instructor = await instructorResponse.json() as { id: string };
  const history = await request.put("/api/planning/records", { data: { kind: "history", instructorId: instructor.id, roomId: rooms[0].id, term: "2025FA", classNumber: "00079", courseLabel: topic, courseCode: "COMP 790", courseTopic: topic, preferenceSatisfied: null, evidenceSource: `Fictional verified roster ${suffix}`, verified: true } });
  expect(history.ok()).toBe(true);
  const response = await request.get(`/api/planning/teaching-history?${new URLSearchParams({ courseCode: "COMP790", term: "2027SP", topic })}`);
  expect(response.ok()).toBe(true);
  const result = await response.json() as TeachingHistoryResult;
  expect(result.truncated).toBe(false);
  expect(result.instructors.find((item) => item.id === instructor.id)).toMatchObject({ priorRoomNames: [rooms[0].name], experience: { courseExperience: { status: "returning", priorTerms: ["2025FA"], evidenceCount: 1 } } });

  await page.goto("/#courses");
  await page.getByText("Instructor preferences, room records and history", { exact: true }).click();
  await page.getByLabel("Teaching history course code", { exact: true }).fill("COMP790");
  await page.getByLabel("Teaching history target term", { exact: true }).fill("2027SP");
  await page.getByLabel("Teaching history topic", { exact: true }).fill(topic);
  await page.getByRole("button", { name: "Look up teaching history", exact: true }).click();
  const evidence = page.locator('[aria-label="Teaching history results"]');
  await expect(evidence).toContainText(`Fictional E2E history ${suffix}`);
  await expect(evidence).toContainText(`Verified prior terms: 2025FA · ${rooms[0].name}`);
  await expect(evidence).toContainText("UNC start date unconfirmed");
  await expect(evidence).toContainText("Login dates do not determine seniority.");

  const different = await request.get(`/api/planning/teaching-history?${new URLSearchParams({ courseCode: "COMP790", term: "2027SP", topic: `Different ${topic}` })}`);
  expect(different.ok()).toBe(true);
  expect((await different.json() as TeachingHistoryResult).instructors.some((item) => item.id === instructor.id)).toBe(false);
});
