import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test.skip(process.env.COMP523_E2E_ROLE_ACCOUNTS !== "1", "Requires the isolated fictional role-account demo.");

test("a student request becomes one local booking and mock calendar event only after staff approval", async ({ browser, page, baseURL }) => {
  const title = "Fictional student event " + randomUUID();
  const staffSession = await browser.newContext({ baseURL });
  let reservationId: string | undefined;
  try {
    await page.goto("/demo");
    await page.getByRole("button", { name: "Continue as demo student" }).click();
    await page.getByRole("link", { name: "Request a room" }).click();
    const schedule = await (await page.request.get("/api/schedule")).json();
    const selector = page.getByRole("combobox", { name: "Room" });
    const options = await selector.locator("option").evaluateAll(items => items.map(item => (item as HTMLOptionElement).value));
    const room = schedule.rooms.find((r: { id: string; googleCalendarId?: string }) => r.googleCalendarId && options.includes(r.id));
    expect(room).toBeTruthy();
    await expect(page.getByRole("link", { name: "Book a CSXL study room" })).toHaveAttribute("href", "https://csxl.unc.edu/coworking/new-reservation");
    expect((await page.request.post("/api/bookings", { data: {} })).status()).toBe(403);
    await page.getByRole("link", { name: "Back to calendar" }).click();
    await page.getByRole("searchbox", { name: "Find a room" }).fill(room.name);
    await page.getByLabel("Or one date").fill("2055-10-13");
    await page.getByLabel("Start time").fill("08:15");
    await page.getByLabel("Length (minutes)").fill("30");
    await page.getByRole("button", { name: room.name, exact: true }).click();
    await page.getByRole("link", { name: `Request ${room.name}`, exact: true }).click();
    await expect(selector).toHaveValue(room.id);
    await expect(page.getByLabel("Date", { exact: true })).toHaveValue("2055-10-13");
    await expect(page.getByLabel("Start time")).toHaveValue("08:15");
    await expect(page.getByLabel("End time")).toHaveValue("08:45");
    await page.getByLabel("Event title").fill(title);
    await page.getByRole("button", { name: "Submit room request" }).click();
    const own = page.getByRole("article").filter({ hasText: title });
    await expect(own).toContainText("Pending staff review");
    await expect(own.getByRole("button", { name: "Approve and sync calendar" })).toHaveCount(0);
    const pending = await (await page.request.get("/api/schedule")).json();
    expect(pending.reservations.filter((r: { title: string }) => r.title === title)).toHaveLength(0);

    const staff = await staffSession.newPage();
    await staff.goto("/demo");
    await staff.getByRole("button", { name: "Continue as demo administrator" }).click();
    await staff.getByRole("link", { name: "Review room requests" }).click();
    const request = staff.getByRole("article").filter({ hasText: title });
    await request.getByRole("button", { name: "Approve and sync calendar" }).click();
    await expect(request).toContainText("Published to the simulated room calendar.");
    const approved = await (await staff.request.get("/api/schedule")).json();
    const rows = approved.reservations.filter((r: { title: string }) => r.title === title);
    expect(rows).toHaveLength(1);
    reservationId = rows[0].id;
    expect(rows[0]).toMatchObject({ source: "LOCAL", googleEventId: expect.any(String), roomId: room.id });
    await page.reload();
    await expect(own).toContainText("Published to the simulated room calendar.");
  } finally {
    if (reservationId) expect((await staffSession.request.post("/api/bookings/cancel", { data: { ids: [reservationId] } })).ok()).toBe(true);
    await staffSession.close();
  }
});
