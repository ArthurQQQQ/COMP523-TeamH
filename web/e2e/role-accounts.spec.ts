import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

// Explicitly opt-in, fictional local accounts. Never invokes a school SSO flow.
test.skip(process.env.COMP523_E2E_ROLE_ACCOUNTS !== "1", "Requires the guarded model-off demo with fictional faculty/admin accounts enabled.");

interface Reservation { id: string; title: string; createdBy: string | null; source: string; status: string; roomId: string; startMinute: number; endMinute: number }
interface Account { email: string; role: string; instructor: { id: string; preferredBuilding: string | null; preferredRoomIds: string[]; preferredTimeWindows?: unknown; requiredFeatures: string[]; notes: string | null } | null; rooms: { id: string; name: string }[] }
interface Schedule { rooms: { id: string; name: string }[]; reservations: Reservation[] }
interface Persona { context: BrowserContext; page: Page }

async function guard(baseURL: string) {
  const url = new URL(baseURL);
  expect(url.protocol).toBe("http:");
  expect(["127.0.0.1", "localhost", "[::1]"]).toContain(url.hostname);
  const { request } = await import("@playwright/test");
  const client = await request.newContext();
  try {
    const result = await client.get(new URL("/api/demo-status", url).toString());
    expect(result.ok()).toBe(true);
    expect(await result.json()).toEqual({ demo: true });
  } finally { await client.dispose(); }
}

async function login(page: Page, account: "faculty" | "administrator") {
  await page.goto("/demo");
  await expect(page.getByRole("region", { name: "Demo account selection" })).toBeVisible();
  const chosen = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/demo/session" && response.request().method() === "POST");
  await page.getByRole("button", { name: `Continue as demo ${account}`, exact: true }).click();
  const response = await chosen;
  if (!response.ok()) throw new Error(`Demo chooser returned ${response.status()}: ${await response.text()}`);
  await expect(page.getByRole("heading", { name: "Room calendar", exact: true })).toBeVisible();
  await expect(page.getByText(`${account === "faculty" ? "Faculty" : "Administrator"} · Demo`, { exact: true })).toBeVisible();
  // The server-rendered calendar is visible before client event handlers are hydrated.
  await expect(page.locator("#assistant .assistant-connection-label")).toHaveText("Tools mode");
}

async function personas(browser: Browser, baseURL: string): Promise<{ faculty: Persona; admin: Persona; close: () => Promise<void> }> {
  await guard(baseURL);
  const facultyContext = await browser.newContext({ baseURL });
  const adminContext = await browser.newContext({ baseURL });
  try {
    const faculty = { context: facultyContext, page: await facultyContext.newPage() };
    const admin = { context: adminContext, page: await adminContext.newPage() };
    await login(faculty.page, "faculty");
    await login(admin.page, "administrator");
    return { faculty, admin, close: async () => { await facultyContext.close(); await adminContext.close(); } };
  } catch (error) { await facultyContext.close(); await adminContext.close(); throw error; }
}

async function account(request: APIRequestContext): Promise<Account> {
  const response = await request.get("/api/account"); expect(response.ok()).toBe(true); return response.json();
}
async function schedule(request: APIRequestContext): Promise<Schedule> {
  const response = await request.get("/api/schedule"); expect(response.ok()).toBe(true); return response.json();
}
async function teachingProfile(page: Page) {
  await page.goto("/#courses");
  const summary = page.getByText("My teaching profile", { exact: true }); await summary.click();
  const panel = page.locator("details.course-panel").filter({ has: summary });
  await expect(panel.getByRole("button", { name: "Save my preferences", exact: true })).toBeVisible();
  return panel;
}
async function showDate(page: Page, date: string) {
  await page.getByRole("searchbox", { name: "Find a room", exact: true }).click();
  await page.getByLabel("Or one date", { exact: true }).fill(date);
  await page.getByRole("button", { name: "Done", exact: true }).click();
}
function bookingButton(page: Page, title: string): Locator {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return page.getByRole("region", { name: "Room timeline" }).getByRole("button", { name: new RegExp(`^${escaped},`) });
}

test("the client demo offers only faculty and administrator sign-in", async ({ page, baseURL }) => {
  await guard(baseURL!);
  await page.goto("/demo");
  const chooser = page.getByRole("region", { name: "Demo account selection" });
  await expect(chooser.getByRole("button")).toHaveText(["Continue as demo faculty", "Continue as demo administrator"]);
  const signup = await page.request.post("/api/demo/session", {
    headers: { Origin: new URL(baseURL!).origin }, data: { account: "student" },
  });
  expect(signup.status()).toBe(400);
  expect((await page.goto("/booking-requests"))?.status()).toBe(404);
});

test("independent faculty/admin accounts show scoped navigation, persist own preferences and enforce query boundaries", async ({ browser, baseURL }, info) => {
  test.setTimeout(75_000);
  const { faculty, admin, close } = await personas(browser, baseURL!);
  let original: Account["instructor"] = null;
  try {
    const facultyAccount = await account(faculty.context.request); original = facultyAccount.instructor;
    const adminAccount = await account(admin.context.request);
    expect(facultyAccount).toMatchObject({ role: "FACULTY", email: "faculty@localhost.invalid", instructor: { id: "comp523-fictional-demo-faculty" } });
    expect(adminAccount).toMatchObject({ role: "ADMIN", email: "demo@localhost.invalid" });
    for (const persona of [faculty, admin]) {
      const navigation = persona.page.getByRole("navigation", { name: "Workspace navigation" });
      await expect(navigation.getByRole("link").nth(0)).toHaveAccessibleName("Calendar");
      await expect(navigation.getByRole("link").nth(1)).toHaveAccessibleName("Assistant");
    }
    await expect(faculty.page.getByRole("link", { name: "Plan", exact: true })).toHaveCount(0);
    await expect(admin.page.getByRole("link", { name: "Plan", exact: true })).toBeVisible();
    await faculty.page.screenshot({ path: info.outputPath("faculty-calendar.png") });
    await admin.page.screenshot({ path: info.outputPath("administrator-calendar.png") });
    await faculty.page.goto("/#semester-planning");
    await expect(faculty.page.getByRole("heading", { name: "Room calendar", exact: true })).toBeVisible();
    await expect(faculty.page.getByLabel("Course CSV", { exact: true })).toHaveCount(0);
    await admin.page.goto("/#courses");
    await expect(admin.page.getByText("Email access and departments", { exact: true })).toBeVisible();
    const panel = await teachingProfile(faculty.page);
    await expect(faculty.page.getByText("Email access and departments", { exact: true })).toHaveCount(0);
    await expect(faculty.page.getByText("Instructor preferences, room records and history", { exact: true })).toHaveCount(0);
    const marker = randomUUID();
    const building = `Fictional preferred building ${marker}`;
    const feature = `Fictional required feature ${marker}`;
    const notes = `Fictional self-service preference acceptance ${marker}`;
    const preferred = facultyAccount.rooms.find((room) => room.name === "FB009")!; expect(preferred).toBeTruthy();
    await panel.getByLabel("Preferred building", { exact: true }).fill(building);
    await panel.getByLabel("Required features", { exact: true }).fill(feature);
    await panel.getByLabel("Preference notes").fill(notes);
    await panel.getByRole("checkbox", { name: preferred.name, exact: true }).check();
    const saved = faculty.page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account" && response.request().method() === "PUT");
    await panel.getByRole("button", { name: "Save my preferences", exact: true }).click();
    expect((await saved).ok()).toBe(true);
    await expect(panel.getByRole("status")).toContainText("Your teaching preferences were saved.");
    await faculty.page.reload();
    const reloaded = await teachingProfile(faculty.page);
    await expect(reloaded.getByLabel("Preferred building", { exact: true })).toHaveValue(building);
    await expect(reloaded.getByLabel("Required features", { exact: true })).toHaveValue(feature);
    await expect(reloaded.getByLabel("Preference notes")).toHaveValue(notes);
    const persisted = await account(faculty.context.request);
    expect(persisted.instructor).toMatchObject({ id: original!.id, preferredBuilding: building, requiredFeatures: [feature], notes });
    expect(persisted.instructor!.preferredRoomIds).toContain(preferred.id);

    await faculty.page.goto("/#assistant");
    const assistant = faculty.page.getByRole("complementary", { name: "Agent workspace" });
    await expect(assistant.getByRole("button", { name: "Check connection", exact: true })).toBeVisible();
    await assistant.getByText("More tools", { exact: true }).click();
    await assistant.getByLabel("Assistant task", { exact: true }).selectOption("search");
    await expect(assistant.getByLabel("Assistant task", { exact: true }).locator('option[value="plan"]')).toHaveCount(0);
    await assistant.getByLabel("Your request", { exact: true }).fill("COMP211");
    await assistant.getByLabel("Assistant search term", { exact: true }).fill("2026FA");
    const queried = faculty.page.waitForResponse((response) => new URL(response.url()).pathname === "/api/planning/assistant" && response.request().method() === "POST");
    await assistant.getByRole("button", { name: "Search courses", exact: true }).click();
    const response = await queried; expect(response.ok()).toBe(true);
    const result = await response.json(); expect(result.mode).toBe("tools"); expect(result.courses.total).toBeGreaterThan(0);
    expect(result.courses.courses[0].code.replace(/\s+/g, "")).toBe("COMP211");
    await expect(assistant.getByRole("region", { name: "Course search results", exact: true })).toContainText(result.courses.courses[0].code);
    await faculty.page.screenshot({ path: info.outputPath("faculty-assistant.png") });
    for (const path of ["/api/admin/access", "/api/planning/records", "/api/imports/annual-csv", "/api/planning/teaching-history?courseCode=COMP211"]) {
      expect((await faculty.context.request.get(path)).status(), path).toBe(403);
    }
    expect((await faculty.context.request.post("/api/planning/semester", { data: { csv: "forbidden" } })).status()).toBe(403);
    expect((await faculty.context.request.post("/api/planning/assistant", { data: { action: "plan", message: "Plan rooms", csv: "forbidden" } })).status()).toBe(403);
    for (const field of ["role", "capability"]) {
      expect((await faculty.context.request.post("/api/planning/assistant", { data: { action: "search", message: "COMP211", [field]: "staff" } })).status()).toBe(400);
    }
    expect((await faculty.context.request.put("/api/account", { data: { preferredRoomIds: [], preferredBuilding: null, requiredFeatures: [], notes: null, instructorId: "foreign" } })).status()).toBe(400);
    expect((await admin.context.request.get("/api/admin/access")).ok()).toBe(true);
    await info.attach("role-scope-proof", { body: JSON.stringify({ faculty: { email: facultyAccount.email, role: facultyAccount.role }, administrator: { email: adminAccount.email, role: adminAccount.role }, query: { mode: result.mode, total: result.courses.total } }), contentType: "application/json" });
  } finally {
    if (original) {
      const restored = await faculty.context.request.put("/api/account", { data: { preferredRoomIds: original.preferredRoomIds, preferredBuilding: original.preferredBuilding, preferredTimeWindows: original.preferredTimeWindows ?? [], requiredFeatures: original.requiredFeatures, notes: original.notes } });
      expect(restored.ok()).toBe(true);
    }
    await close();
  }
});

test("faculty can create/edit/cancel an owned booking but cannot manage an admin booking or mixed batch", async ({ browser, baseURL }, info) => {
  test.setTimeout(90_000);
  const { faculty, admin, close } = await personas(browser, baseURL!);
  const marker = `Fictional role-acceptance ${info.project.name} ${randomUUID()}`;
  const ownTitle = `${marker} faculty`, revisedTitle = `${marker} faculty revised`, foreignTitle = `${marker} administrator`;
  const ownedTitles = new Set([ownTitle, revisedTitle, foreignTitle]);
  const date = { chromium: "2033-09-12", firefox: "2033-09-13", webkit: "2033-09-14" }[info.project.name]!;
  try {
    const initial = await schedule(admin.context.request);
    const firstRoom = initial.rooms.find((room) => room.name === "FB009")!;
    const secondRoom = initial.rooms.find((room) => room.name === "SN011")!;
    expect(firstRoom).toBeTruthy(); expect(secondRoom).toBeTruthy();
    const foreignBody = { roomId: firstRoom.id, title: foreignTitle, startDate: date, startMinute: 600, endMinute: 630 };
    const foreignResponse = await admin.context.request.post("/api/bookings", { data: foreignBody }); expect(foreignResponse.ok()).toBe(true);
    const foreign = (await foreignResponse.json()).booking as Reservation;
    expect(foreign).toMatchObject({ source: "LOCAL", createdBy: "demo@localhost.invalid" });

    await showDate(faculty.page, date);
    await faculty.page.getByRole("button", { name: "Reserve a room", exact: true }).click();
    const createDialog = faculty.page.getByRole("dialog", { name: "Reserve a room", exact: true });
    await createDialog.getByLabel("Title", { exact: true }).fill(ownTitle);
    await createDialog.getByLabel("Room").selectOption(firstRoom.id);
    await createDialog.getByLabel("Date", { exact: true }).fill(date);
    await createDialog.getByLabel("Start", { exact: true }).fill("14:00");
    await createDialog.getByLabel("End", { exact: true }).fill("15:00");
    const created = faculty.page.waitForResponse((response) => new URL(response.url()).pathname === "/api/bookings" && response.request().method() === "POST");
    await createDialog.getByRole("button", { name: "Reserve room", exact: true }).click();
    const createdResponse = await created; expect(createdResponse.ok()).toBe(true);
    const own = (await createdResponse.json()).booking as Reservation;
    expect(own).toMatchObject({ title: ownTitle, source: "LOCAL", createdBy: "faculty@localhost.invalid" });
    await expect(createDialog).toBeHidden();
    await expect(bookingButton(faculty.page, ownTitle)).toBeVisible();

    expect((await faculty.context.request.patch(`/api/bookings/${foreign.id}`, { data: { ...foreignBody, title: `${foreignTitle} illicit`, dryRun: true } })).status()).toBe(403);
    expect((await faculty.context.request.post("/api/bookings/cancel", { data: { ids: [foreign.id] } })).status()).toBe(403);
    expect((await faculty.context.request.post("/api/bookings/cancel", { data: { ids: [own.id, foreign.id] } })).status()).toBe(403);
    for (const field of ["actor", "role", "ownerOnly", "createdBy"]) {
      expect((await faculty.context.request.patch(`/api/bookings/${foreign.id}`, { data: { ...foreignBody, [field]: "admin" } })).status()).toBe(400);
    }
    const untouched = await schedule(admin.context.request);
    expect(untouched.reservations.find((row) => row.id === own.id)).toMatchObject({ status: "ACTIVE", title: ownTitle });
    expect(untouched.reservations.find((row) => row.id === foreign.id)).toMatchObject({ status: "ACTIVE", title: foreignTitle });

    await faculty.page.reload(); await showDate(faculty.page, date);
    await bookingButton(faculty.page, foreignTitle).click();
    const foreignDetail = faculty.page.getByRole("dialog", { name: foreignTitle, exact: true });
    await expect(foreignDetail.getByRole("button", { name: "Edit booking", exact: true })).toHaveCount(0);
    await expect(foreignDetail.getByRole("button", { name: "Cancel booking…", exact: true })).toHaveCount(0);
    await foreignDetail.getByRole("button", { name: "Close", exact: true }).click();
    await bookingButton(faculty.page, ownTitle).click();
    const ownDetail = faculty.page.getByRole("dialog", { name: ownTitle, exact: true });
    await ownDetail.getByRole("button", { name: "Edit booking", exact: true }).click();
    const edit = faculty.page.getByRole("dialog", { name: "Edit booking", exact: true });
    await edit.getByLabel("Title", { exact: true }).fill(revisedTitle);
    await edit.getByLabel("Room").selectOption(secondRoom.id);
    await edit.getByLabel("Start", { exact: true }).fill("15:15");
    await edit.getByLabel("End", { exact: true }).fill("16:00");
    const updated = faculty.page.waitForResponse((response) => new URL(response.url()).pathname === `/api/bookings/${own.id}` && response.request().method() === "PATCH");
    await edit.getByRole("button", { name: "Save changes", exact: true }).click();
    const updateResponse = await updated; expect(updateResponse.ok()).toBe(true);
    expect((await updateResponse.json()).booking).toMatchObject({ id: own.id, title: revisedTitle, roomId: secondRoom.id, createdBy: "faculty@localhost.invalid", startMinute: 915, endMinute: 960 });
    await expect(edit).toBeHidden();
    // Wait for the real router refresh to render the changed record before forcing a full reload.
    await expect(bookingButton(faculty.page, revisedTitle)).toBeVisible();
    await expect(bookingButton(faculty.page, ownTitle)).toHaveCount(0);
    await faculty.page.reload(); await showDate(faculty.page, date);
    await expect(bookingButton(faculty.page, revisedTitle)).toBeVisible();
    await bookingButton(faculty.page, revisedTitle).click();
    const revised = faculty.page.getByRole("dialog", { name: revisedTitle, exact: true });
    await revised.getByRole("button", { name: "Cancel booking…", exact: true }).click();
    expect((await schedule(admin.context.request)).reservations.find((row) => row.id === own.id)).toMatchObject({ status: "ACTIVE" });
    const cancelled = faculty.page.waitForResponse((response) => new URL(response.url()).pathname === "/api/bookings/cancel" && response.request().method() === "POST");
    await revised.getByRole("button", { name: "Yes, cancel it", exact: true }).click();
    const cancelResponse = await cancelled; expect(cancelResponse.ok()).toBe(true); expect(await cancelResponse.json()).toMatchObject({ cancelled: 1 });
    await expect(revised).toBeHidden();
    await expect(bookingButton(faculty.page, revisedTitle)).toHaveCount(0);
    const after = await schedule(admin.context.request);
    expect(after.reservations.some((row) => row.id === own.id)).toBe(false);
    expect(after.reservations.find((row) => row.id === foreign.id)).toMatchObject({ status: "ACTIVE", title: foreignTitle });
    await faculty.page.reload(); await showDate(faculty.page, date);
    await expect(bookingButton(faculty.page, revisedTitle)).toHaveCount(0);
    const available = await faculty.context.request.post("/api/bookings", { data: { roomId: secondRoom.id, title: `${marker} dry check`, startDate: date, startMinute: 915, endMinute: 960, dryRun: true } });
    expect(available.ok()).toBe(true); expect(await available.json()).toEqual({ booking: null, conflicts: [] });
    await info.attach("ownership-proof", { body: JSON.stringify({ own: { id: own.id, createdBy: own.createdBy }, foreign: { id: foreign.id, createdBy: foreign.createdBy }, cancelled: own.id, foreignStillActive: true }), contentType: "application/json" });
  } finally {
    const leftovers = (await schedule(admin.context.request)).reservations.filter((row) => row.source === "LOCAL" && ownedTitles.has(row.title));
    if (leftovers.length) {
      const cleaned = await admin.context.request.post("/api/bookings/cancel", { data: { ids: leftovers.map((row) => row.id) } }); expect(cleaned.ok()).toBe(true);
    }
    await close();
  }
});

test("signed demo sessions reject tampering and cross-origin changes; logout is isolated to its browser context", async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { faculty, admin, close } = await personas(browser, baseURL!);
  try {
    const cookies = await faculty.context.cookies();
    const cookie = cookies.find((item) => item.name === "comp523-demo-account")!; expect(cookie).toBeTruthy();
    expect({ httpOnly: cookie.httpOnly, sameSite: cookie.sameSite, path: cookie.path }).toEqual({ httpOnly: true, sameSite: "Lax", path: "/" });
    expect(await faculty.page.evaluate(() => document.cookie.includes("comp523-demo-account="))).toBe(false);
    expect((await faculty.context.request.post("/api/demo/session", { headers: { Origin: "https://example.invalid" }, data: { account: "admin" } })).status()).toBe(403);
    expect((await account(faculty.context.request)).role).toBe("FACULTY");
    const [payload, signature] = cookie.value.split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString("utf8")), account: "admin" })).toString("base64url");
    await faculty.context.addCookies([{ ...cookie, value: `${forgedPayload}.${signature}` }]);
    expect((await faculty.context.request.get("/api/account")).status()).toBe(403);
    expect((await faculty.context.request.get("/api/admin/access")).status()).toBe(403);
    expect((await admin.context.request.get("/api/admin/access")).ok()).toBe(true);
    await login(faculty.page, "faculty");
    await faculty.page.getByText("Faculty · Demo", { exact: true }).click();
    await faculty.page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(faculty.page).toHaveURL(/\/demo$/);
    expect((await faculty.context.request.get("/api/account")).status()).toBe(403);
    expect((await faculty.context.cookies()).some((item) => item.name === "comp523-demo-account")).toBe(false);
    expect((await admin.context.request.get("/api/admin/access")).ok()).toBe(true);
    expect((await account(admin.context.request)).role).toBe("ADMIN");
  } finally { await close(); }
});
