import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

test("Faculty time preferences persist and staff can export them and refresh conflict alerts", async ({ browser, baseURL }, info) => {
  test.skip(process.env.RUN_STAFF_PREFERENCES_E2E !== "1", "Requires an explicit fictional-role fullcore demo acceptance run.");
  test.setTimeout(90_000);
  const supplied = process.env.COMP523_E2E_DATABASE_URL;
  if (!supplied || !baseURL) throw new Error("Supply the explicit fullcore database and role-enabled demo server.");
  const source = new URL(supplied), server = new URL(baseURL);
  const local = ["127.0.0.1", "localhost", "[::1]"];
  if (!["postgres:", "postgresql:"].includes(source.protocol) || !local.includes(source.hostname) || source.port !== "55429" || !/^\/comp523_fullcore_[a-zA-Z0-9_]+_demo$/u.test(source.pathname) || server.protocol !== "http:" || !local.includes(server.hostname) || server.username || server.password) throw new Error("Preference acceptance requires the named loopback fullcore demo database and preview.");
  const admin = await browser.newContext({ baseURL }), faculty = await browser.newContext({ baseURL });
  const db = new PrismaClient({ datasources: { db: { url: supplied } } });
  const marker = randomUUID(), roomId = `preference-room-${marker}`, profileId = `preference-export-${marker}`;
  const notes = `Fictional time preference acceptance ${marker}`;
  const fixtureBuilding = `fictional-building-${marker}`;
  const actor = "faculty@localhost.invalid", instructorId = "comp523-fictional-demo-faculty";
  const report: Record<string, unknown> = { marker };
  const ownedAuditIds = new Set<string>();
  let original: { preferredRoomIds: string[]; preferredBuilding: string | null; requiredFeatures: string[]; preferredTimeWindows?: unknown; notes: string | null } | null = null;
  let saveStarted = false;
  try {
    const guard = await admin.request.get("/api/demo-status"); expect(guard.ok()).toBe(true); expect(await guard.json()).toEqual({ demo: true });
    for (const [context, account, email, role] of [[admin, "admin", "demo@localhost.invalid", "ADMIN"], [faculty, "faculty", actor, "FACULTY"]] as const) {
      expect((await context.request.post("/api/demo/session", { data: { account }, headers: { Origin: server.origin } })).status()).toBe(200);
      expect(await (await context.request.get("/api/account")).json()).toMatchObject({ email, role });
    }
    const before = await (await faculty.request.get("/api/account")).json();
    expect(before.instructor).toMatchObject({ id: instructorId }); original = before.instructor;
    await db.room.create({ data: { id: roomId, name: `Fictional preference room ${marker}`, capacity: 20, googleCalendarId: null } });
    await db.instructorProfile.create({ data: { id: profileId, name: `Fictional export profile ${marker}`, notes, preferredRoomIds: [roomId] } });
    const binding = await (await admin.request.get("/api/planning/preferences-export?format=json")).json();
    expect(binding.instructors).toContainEqual(expect.objectContaining({ id: profileId, preferredRoomNames: [`Fictional preference room ${marker}`] }));
    const page = await faculty.newPage(); await page.goto("/#courses");
    await page.getByText("My teaching profile", { exact: true }).click();
    const panel = page.locator("details").filter({ has: page.locator("summary").filter({ hasText: /^My teaching profile$/ }) });
    await expect(panel.getByRole("button", { name: "Save my preferences", exact: true })).toBeVisible();
    await panel.getByRole("textbox", { name: "Preference notes", exact: true }).fill(notes);
    await panel.getByRole("textbox", { name: "Preferred building", exact: true }).fill(fixtureBuilding);
    const windows = panel.getByRole("group", { name: "Preferred meeting times", exact: true });
    while (await windows.getByRole("button", { name: /^Remove window / }).count()) await windows.getByRole("button", { name: /^Remove window / }).last().click();
    await windows.getByRole("button", { name: "Add preferred time", exact: true }).click();
    await windows.getByRole("checkbox", { name: "Mon", exact: true }).check();
    await windows.getByRole("checkbox", { name: "Wed", exact: true }).check();
    await windows.getByLabel("Preferred start 1", { exact: true }).fill("09:00");
    await expect(windows).toContainText("America/New_York");
    const end = windows.getByRole("textbox", { name: "Preferred end 1", exact: true });
    await end.clear(); await end.pressSequentially("24:00");
    await expect(end).toHaveValue("24:00"); expect(await end.evaluate((element: HTMLInputElement) => element.checkValidity())).toBe(true);
    expect(JSON.parse(await windows.locator('input[name="preferredTimeWindows"]').inputValue())[0].endMinute).toBe(1440);
    await end.clear(); await end.pressSequentially("1");
    await expect(end).toHaveValue("1"); expect(await end.evaluate((element: HTMLInputElement) => element.checkValidity())).toBe(false);
    expect(JSON.parse(await windows.locator('input[name="preferredTimeWindows"]').inputValue())[0].endMinute).toBeNull();
    await end.pressSequentially("1:00"); await expect(end).toHaveValue("11:00");
    expect(await end.evaluate((element: HTMLInputElement) => element.checkValidity())).toBe(true);
    const preferredTimeWindows = [{ days: ["MON", "WED"], startMinute: 540, endMinute: 660 }];
    const priorAuditIds = new Set((await db.accessAudit.findMany({ where: { actorEmail: actor, action: "OWN_PREFERENCES_UPDATED" }, select: { id: true } })).map((row) => row.id));
    saveStarted = true;
    const saved = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account" && response.request().method() === "PUT");
    await panel.getByRole("button", { name: "Save my preferences", exact: true }).click(); expect((await saved).ok()).toBe(true);
    for (const row of await db.accessAudit.findMany({ where: { actorEmail: actor, action: "OWN_PREFERENCES_UPDATED" }, select: { id: true } })) if (!priorAuditIds.has(row.id)) ownedAuditIds.add(row.id);
    await expect(panel.getByRole("status").filter({ hasText: "preferences were saved" })).toBeVisible();
    await page.reload(); await page.getByText("My teaching profile", { exact: true }).click();
    await expect(panel.getByLabel("Preferred start 1", { exact: true })).toHaveValue("09:00");
    await expect(panel.getByRole("textbox", { name: "Preferred end 1", exact: true })).toHaveValue("11:00");
    const persisted = await db.instructorProfile.findUniqueOrThrow({ where: { id: instructorId } });
    expect(persisted.preferredTimeWindows).toEqual(preferredTimeWindows);
    expect((await faculty.request.get("/api/planning/preferences-export?format=csv")).status()).toBe(403);
    expect((await faculty.request.get("/api/planning/conflict-alerts")).status()).toBe(403);
    const exported = await (await admin.request.get("/api/planning/preferences-export?format=json")).json();
    expect(exported.instructors).toContainEqual(expect.objectContaining({ id: instructorId, preferredTimeWindows, notes, timePreferencePolicy: "advisory_fixed_course_times_preserved" }));
    const adminPage = await admin.newPage(); await adminPage.goto("/#courses");
    await adminPage.getByText("Instructor preferences, room records and history", { exact: true }).click();
    const downloading = adminPage.waitForEvent("download");
    await adminPage.getByRole("link", { name: "Export all preferences CSV", exact: true }).click();
    const download = await downloading; const path = info.outputPath("instructor-preferences.csv"); await download.saveAs(path);
    const csv = await readFile(path, "utf8"); expect(csv).toContain("preferred_time_windows_json"); expect(csv).toContain(notes); expect(csv).toContain("America/New_York");
    report.preferenceExport = { instructorId, preferredTimeWindows, downloaded: download.suggestedFilename(), staffOnly: true };
    const title = `Fictional scheduling alert ${marker}`;
    await db.roomReservation.createMany({ data: [1, 2].map((index) => ({ id: `alert-${index}-${marker}`, roomId, title: `${title} ${index}`, days: ["MON"], startMinute: 540, endMinute: 600, startDate: new Date("2039-02-07"), endDate: new Date("2039-02-07"), source: "LOCAL", externalId: `local-alert-${index}-${marker}`, createdBy: `fixture-${marker}@example.invalid` })) });
    await adminPage.getByText(/^Scheduling alerts/).click();
    const alerts = adminPage.getByLabel("Staff scheduling alerts", { exact: true });
    await expect(alerts).toContainText(title);
    await db.roomReservation.updateMany({ where: { id: `alert-2-${marker}`, roomId }, data: { status: "CANCELLED" } });
    const refreshed = adminPage.waitForResponse((response) => new URL(response.url()).pathname === "/api/planning/conflict-alerts");
    await alerts.getByRole("button", { name: "Refresh scheduling alerts", exact: true }).click(); expect((await refreshed).ok()).toBe(true);
    await expect(alerts.getByText(new RegExp(title, "u"))).toHaveCount(0);
    report.conflictRefresh = { appeared: true, disappearedAfterCancellation: true, emailSent: false };
  } finally {
    try {
      for (const row of await db.accessAudit.findMany({ where: { actorEmail: actor, action: "OWN_PREFERENCES_UPDATED", details: { path: ["preferredBuilding"], equals: fixtureBuilding } }, select: { id: true } })) ownedAuditIds.add(row.id);
      if (saveStarted && original) {
        const known = new Set((await db.accessAudit.findMany({ where: { actorEmail: actor, action: "OWN_PREFERENCES_UPDATED" }, select: { id: true } })).map((row) => row.id));
        const restored = await faculty.request.put("/api/account", { data: { preferredRoomIds: original.preferredRoomIds, preferredBuilding: original.preferredBuilding, requiredFeatures: original.requiredFeatures, preferredTimeWindows: original.preferredTimeWindows ?? [], notes: original.notes } });
        expect(restored.ok()).toBe(true);
        for (const row of await db.accessAudit.findMany({ where: { actorEmail: actor, action: "OWN_PREFERENCES_UPDATED" }, select: { id: true } })) if (!known.has(row.id)) ownedAuditIds.add(row.id);
        expect((await db.instructorProfile.findUniqueOrThrow({ where: { id: instructorId } })).preferredTimeWindows).toEqual(original.preferredTimeWindows ?? []);
      }
      await db.accessAudit.deleteMany({ where: { id: { in: [...ownedAuditIds] }, actorEmail: actor, action: "OWN_PREFERENCES_UPDATED" } });
      await db.instructorProfile.deleteMany({ where: { id: profileId, notes } });
      await db.room.deleteMany({ where: { id: roomId, name: `Fictional preference room ${marker}` } });
      const cleaned = { profiles: await db.instructorProfile.count({ where: { id: profileId } }), rooms: await db.room.count({ where: { id: roomId } }), audits: await db.accessAudit.count({ where: { id: { in: [...ownedAuditIds] } } }), reservations: await db.roomReservation.count({ where: { roomId } }) };
      expect(cleaned).toEqual({ profiles: 0, rooms: 0, audits: 0, reservations: 0 }); report.cleaned = cleaned;
    } finally { await info.attach("staff-preferences-acceptance.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" }); await db.$disconnect(); await Promise.all([admin.close(), faculty.close()]); }
  }
});
