import { openBatchRoomProposals } from "./workspace-helpers";
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const csv = [
  "id,title,enrollment,days,start,end,startDate,endDate,preferredBuilding",
  "REVIEW-1,Fictional spring seminar,20,MWF,09:00,09:50,2027-01-11,2027-04-30,FB",
  "REVIEW-2,Fictional large lecture,999,TR,14:00,15:15,2027-01-11,2027-04-30,SN",
].join("\n");

test("workbench exposes truthful source and assistant status", async ({ page }) => {
  await page.goto("/#schedule");
  await expect(page.getByRole("heading", { name: "Room calendar", level: 1 })).toBeVisible();
  await page.getByRole("navigation", { name: "Workspace navigation", exact: true }).getByText("More", { exact: true }).click();
  await expect(page.getByLabel("Data sources")).toContainText("Full-semester coverage unverified");
  await page.getByRole("link", { name: "Assistant", exact: true }).click();
  await expect(page.getByLabel("Agent workspace")).toContainText("Tools mode");
  await expect(page.getByLabel("Agent workspace")).toContainText("AI is not configured");
  await page.getByRole("link", { name: "Calendar", exact: true }).click();
  await expect(page.getByRole("searchbox", { name: "Find a room", exact: true })).toBeVisible();
});

test("semester preview preserves unresolved requests, exports and database state", async ({ page, request }) => {
  const before = await (await request.get("/api/schedule")).json();
  await page.goto("/#semester-planning");
  await openBatchRoomProposals(page);
  await page.getByLabel("Course CSV", { exact: true }).fill(csv);
  const response = page.waitForResponse((r) => r.url().includes("/api/planning/semester") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Generate read-only draft" }).click();
  const preview = await (await response).json();
  expect(preview.plan.summary).toEqual({ requested: 2, proposed: 1, unassigned: 1 });
  expect(preview.coverage.every((item: { status: string }) => item.status === "unknown")).toBe(true);
  await expect(page.getByRole("heading", { name: "Your review draft" })).toBeVisible();
  await expect(page.getByText("Fictional large lecture (REVIEW-2)")).toBeVisible();
  await expect(page.getByText("Draft proposals only. No rooms have been reserved.")).toBeVisible();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download JSON" }).click();
  const file = await downloaded;
  const exported = JSON.parse(await readFile((await file.path())!, "utf8"));
  expect(exported.plan.unassigned[0].request.id).toBe("REVIEW-2");
  expect(exported.sources.twentyFiveLiveMode).toBe("mock");
  expect(exported.coverage).toEqual(preview.coverage);
  expect(exported.coverage.length).toBe(before.rooms.length * preview.plan.summary.requested);
  const after = await (await request.get("/api/schedule")).json();
  // The API does not promise database row order. Compare every record and field by unique ID.
  const orderedMeetings = (rows: { id: string }[]) => {
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    return [...rows].sort((a, b) => a.id.localeCompare(b.id));
  };
  expect({ ...after, meetings: orderedMeetings(after.meetings) }).toEqual({ ...before, meetings: orderedMeetings(before.meetings) });
});

test("draft recovery is explicit and clear removes browser data", async ({ page }) => {
  await page.goto("/#semester-planning");
  await openBatchRoomProposals(page);
  await page.getByLabel("Course CSV", { exact: true }).fill(csv);
  await page.reload();
  await openBatchRoomProposals(page);
  await expect(page.getByLabel("Course CSV", { exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "Restore saved draft" }).click();
  await expect(page.getByLabel("Course CSV", { exact: true })).toHaveValue(csv);
  await page.getByRole("button", { name: "Clear draft" }).click();
  await expect(page.getByLabel("Course CSV", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Restore saved draft" })).toBeHidden();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByLabel("Course CSV", { exact: true })).toHaveValue(csv);
  await page.getByRole("button", { name: "Load fictional example" }).click();
  await expect(page.getByLabel("Course CSV", { exact: true })).not.toHaveValue(csv);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByLabel("Course CSV", { exact: true })).toHaveValue(csv);
});

test("editing CSV invalidates an existing proposal", async ({ page }) => {
  await page.goto("/#semester-planning");
  await openBatchRoomProposals(page);
  await page.getByLabel("Course CSV", { exact: true }).fill(csv);
  await page.getByRole("button", { name: "Generate read-only draft" }).click();
  await expect(page.getByRole("heading", { name: "Your review draft" })).toBeVisible();
  await page.getByLabel("Course CSV", { exact: true }).fill(csv.replace("20,MWF", "21,MWF"));
  await expect(page.getByRole("heading", { name: "Your review draft" })).toBeHidden();
});

test("a late preview response cannot replace edited input", async ({ page, request }) => {
  const payload = await (await request.post("/api/planning/semester", { data: { csv } })).json();
  let release!: () => void;
  let intercepted!: () => void;
  let finished!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const started = new Promise<void>((resolve) => { intercepted = resolve; });
  const completed = new Promise<void>((resolve) => { finished = resolve; });
  await page.route("**/api/planning/semester", async (route) => {
    intercepted();
    await gate;
    try { await route.fulfill({ json: payload }); } finally { finished(); }
  });
  await page.goto("/#semester-planning");
  await openBatchRoomProposals(page);
  await page.getByLabel("Course CSV", { exact: true }).fill(csv);
  await page.getByRole("button", { name: "Generate read-only draft" }).click();
  await started;
  await page.getByLabel("Course CSV", { exact: true }).fill(csv.replace("20,MWF", "21,MWF"));
  release();
  await completed;
  await expect(page.getByRole("heading", { name: "Your review draft" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Generate read-only draft" })).toBeEnabled();
});

test("ITS file-mode previews stay visible and clearly identify the snapshot", async ({ page, request }) => {
  const payload = await (await request.post("/api/planning/semester", { data: { csv } })).json();
  payload.sources.twentyFiveLiveMode = "file";
  await page.route("**/api/planning/semester", (route) => route.fulfill({ json: payload }));
  await page.goto("/#semester-planning");
  await openBatchRoomProposals(page);
  await page.getByLabel("Course CSV", { exact: true }).fill(csv);
  await page.getByRole("button", { name: "Generate read-only draft" }).click();
  await expect(page.getByRole("heading", { name: "Your review draft" })).toBeVisible();
  await expect(page.getByText("ITS export snapshot", { exact: true })).toBeVisible();
});

test("assistant runs the real read-only preview tool without a model", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Assistant", exact: true }).click();
  const panel = page.getByLabel("Agent workspace");
  await expect(panel).toContainText("Tools mode");
  await panel.getByText("More tools", { exact: true }).click();
  await panel.getByRole("button", { name: "Add course requests" }).click();
  await panel.getByLabel("Course requests CSV").fill(csv);
  await expect(panel.getByLabel("Your request")).toHaveValue("");
  const agentResponse = page.waitForResponse((r) => r.url().includes("/api/planning/assistant") && r.request().method() === "POST");
  await panel.getByRole("button", { name: "Generate room proposals", exact: true }).click();
  const displayed = await (await agentResponse).json();
  await expect(panel.getByRole("heading", { name: "Assistant response" })).toBeVisible();
  await expect(panel.getByText("Draft only. No rooms reserved. Verify availability and term coverage.", { exact: true })).toBeVisible();
  await expect(panel.getByText("Fictional spring seminar", { exact: true })).toBeVisible();
  await expect(panel.getByLabel("Unassigned courses").getByText("Fictional large lecture", { exact: true })).toBeVisible();
  await panel.getByText("Details", { exact: true }).click();
  await expect(panel.getByRole("button", { name: "Download JSON" })).toBeVisible({ timeout: 2000 });
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download JSON" }).click();
  const file = await download;
  const exported = JSON.parse(await readFile((await file.path())!, "utf8"));
  expect(exported).toEqual(displayed.preview);
  expect(exported.plan.summary).toEqual({ requested: 2, proposed: 1, unassigned: 1 });
  expect(exported.plan.assignments[0].request.id).toBe("REVIEW-1");
  expect(exported.plan.unassigned[0].request.id).toBe("REVIEW-2");
  await panel.getByText("Preferences and fairness", { exact: true }).click();
  await expect(panel.getByLabel("Allocation policy and instructor outcomes", { exact: true })).toBeVisible();
  await panel.getByLabel("Your request").fill("A different request");
  await expect(panel.getByRole("heading", { name: "Assistant response" })).toBeHidden();
});

test("invalid assistant input does not grant apply authority", async ({ request }) => {
  const response = await request.post("/api/planning/assistant", { data: { message: "Apply everything", csv, actor: "admin", apply: true } });
  expect(response.status()).toBe(400);
});

test("assistant failure keeps the question available for retry", async ({ page }) => {
  await page.route("**/api/planning/assistant", async (route) => {
    if (route.request().method() === "GET") return route.continue();
    return route.fulfill({ status: 502, json: { error: "Provider is temporarily unavailable." } });
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Assistant", exact: true }).click();
  const panel = page.getByLabel("Agent workspace");
  await expect(panel).toContainText("Tools mode");
  await panel.getByLabel("Your request").fill("Keep this scheduling request");
  await panel.getByText("More tools", { exact: true }).click();
  await panel.getByRole("button", { name: "Add course requests" }).click();
  await panel.getByLabel("Course requests CSV").fill(csv);
  await panel.getByRole("button", { name: "Generate room proposals", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("Provider is temporarily unavailable");
  await expect(panel.getByLabel("Your request")).toHaveValue("Keep this scheduling request");
  await expect(panel.getByRole("button", { name: "Generate room proposals", exact: true })).toBeEnabled();
});

test("mobile layout keeps workbench and assistant within the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 446, height: 844 });
  await page.goto("/#schedule");
  await expect(page.getByRole("heading", { name: "Room calendar", level: 1 })).toBeVisible();
  const overflowing = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflowing).toBe(false);
  await page.getByRole("link", { name: "Assistant", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Scheduling assistant", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Agent workspace")).toBeVisible();
});

test("task navigation preserves the draft and supports browser history", async ({ page }) => {
  await page.goto("/#semester-planning");
  await openBatchRoomProposals(page);
  await page.getByLabel("Course CSV", { exact: true }).fill(csv);
  await page.getByRole("navigation", { name: "Workspace navigation", exact: true }).getByText("More", { exact: true }).click();
  await page.getByRole("link", { name: "Courses", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Courses & data", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Course CSV", { exact: true })).toBeHidden();
  await page.goBack();
  await expect(page.getByLabel("Course CSV", { exact: true })).toHaveValue(csv);
  await expect(page.getByLabel("Course CSV", { exact: true })).toBeVisible();
});

test("skip link focuses the current task without expanding optional batch tools", async ({ page }) => {
  await page.goto("/#semester-planning");
  await expect(page.getByRole("link", { name: "Open term planner", exact: true })).toBeVisible();
  const skip = page.getByRole("link", { name: "Skip to workspace" });
  await skip.focus();
  await skip.press("Enter");
  await expect(page).toHaveURL(/#semester-planning$/);
  await expect(page.getByText("Batch room proposals", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Course CSV", { exact: true })).toBeHidden();
  await expect(page.locator("#task-content")).toBeFocused();
});

test("search dismissal restores keyboard focus and qualifies its evidence", async ({ page }) => {
  await page.goto("/#schedule");
  const search = page.getByRole("searchbox", { name: "Find a room", exact: true });
  await search.fill("Wednesday 1:15 min class with capacity at least 50");
  const panel = page.locator("#room-search-panel");
  await expect(panel).toContainText("current availability is unverified");
  await expect(panel).toContainText("No loaded conflicts");
  await panel.getByRole("button", { name: "Done", exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(search).toBeFocused();
  await search.click();
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel("Or one date", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Done", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeHidden();
  await expect(search).toBeFocused();
  await search.click();
  await expect(panel).toBeVisible();
  await page.getByRole("link", { name: "Plan", exact: true }).focus();
  await expect(panel).toBeHidden();
});

test("issues start compact and booking dialogs have an accessible name", async ({ page }) => {
  await page.goto("/#schedule");
  await expect(page.getByRole("button", { name: /Resolve COMP/ }).first()).toBeHidden();
  await page.getByText("Review issues", { exact: true }).click();
  await expect(page.getByRole("button", { name: /Resolve COMP/ }).first()).toBeVisible();
  await page.getByRole("button", { name: "Reserve a room", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Reserve a room", exact: true })).toBeVisible();
});

test("week calendar loads on demand and opens named course details", async ({ page }) => {
  await page.goto("/#schedule");
  await page.getByRole("button", { name: "Week calendar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Next Week", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /COMP 211-001.*FB009/ }).first().click();
  await expect(page.getByRole("dialog", { name: /COMP 211-001/ })).toBeVisible();
});
