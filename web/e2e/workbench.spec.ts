import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const csv = [
  "id,title,enrollment,days,start,end,startDate,endDate,preferredBuilding",
  "REVIEW-1,Fictional spring seminar,20,MWF,09:00,09:50,2027-01-11,2027-04-30,FB",
  "REVIEW-2,Fictional large lecture,999,TR,14:00,15:15,2027-01-11,2027-04-30,SN",
].join("\n");

test("workbench exposes truthful source and assistant status", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your scheduling workspace" })).toBeVisible();
  await expect(page.getByLabel("Data sources")).toContainText("Full-semester coverage unverified");
  await expect(page.getByLabel("Agent workspace")).toContainText("Tools mode");
  await expect(page.getByLabel("Agent workspace")).toContainText("AI is not configured");
  await expect(page.getByLabel("Find a room")).toBeVisible();
});

test("semester preview preserves unresolved requests, exports and database state", async ({ page, request }) => {
  const before = await (await request.get("/api/schedule")).json();
  await page.goto("/#semester-planning");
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
  expect(exported.coverage.length).toBe(26);
  const after = await (await request.get("/api/schedule")).json();
  expect(after).toEqual(before);
});

test("draft recovery is explicit and clear removes browser data", async ({ page }) => {
  await page.goto("/#semester-planning");
  await page.getByLabel("Course CSV", { exact: true }).fill(csv);
  await page.reload();
  await expect(page.getByLabel("Course CSV", { exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "Restore saved draft" }).click();
  await expect(page.getByLabel("Course CSV", { exact: true })).toHaveValue(csv);
  await page.getByRole("button", { name: "Clear draft" }).click();
  await expect(page.getByLabel("Course CSV", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Restore saved draft" })).toBeHidden();
});

test("editing CSV invalidates an existing proposal", async ({ page }) => {
  await page.goto("/#semester-planning");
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
  await page.getByLabel("Course CSV", { exact: true }).fill(csv);
  await page.getByRole("button", { name: "Generate read-only draft" }).click();
  await expect(page.getByRole("heading", { name: "Your review draft" })).toBeVisible();
  await expect(page.getByText("ITS export snapshot", { exact: true })).toBeVisible();
});

test("assistant runs the real read-only preview tool without a model", async ({ page }) => {
  await page.goto("/");
  const panel = page.getByLabel("Agent workspace");
  await expect(panel).toContainText("Tools mode");
  await panel.getByRole("button", { name: "Plan from CSV" }).click();
  await panel.getByText("Attach course CSV", { exact: false }).first().click();
  await panel.getByLabel("Course requests CSV").fill(csv);
  const agentResponse = page.waitForResponse((r) => r.url().includes("/api/planning/assistant") && r.request().method() === "POST");
  await panel.getByRole("button", { name: "Ask assistant" }).click();
  const displayed = await (await agentResponse).json();
  await expect(panel.getByRole("heading", { name: "Assistant response" })).toBeVisible();
  await expect(panel.getByText("Coverage unknown · Review required")).toBeVisible();
  await expect(panel.getByText("Fictional spring seminar", { exact: true })).toBeVisible();
  await expect(panel.getByText("Fictional large lecture (REVIEW-2)")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Download JSON" })).toBeVisible({ timeout: 2000 });
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download JSON" }).click();
  const file = await download;
  const exported = JSON.parse(await readFile((await file.path())!, "utf8"));
  expect(exported).toEqual(displayed.preview);
  expect(exported.plan.summary).toEqual({ requested: 2, proposed: 1, unassigned: 1 });
  expect(exported.plan.assignments[0].request.id).toBe("REVIEW-1");
  expect(exported.plan.unassigned[0].request.id).toBe("REVIEW-2");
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
  const panel = page.getByLabel("Agent workspace");
  await expect(panel).toContainText("Tools mode");
  await panel.getByLabel("Your request").fill("Keep this scheduling request");
  await panel.getByRole("button", { name: "Ask assistant" }).click();
  await expect(panel.getByRole("alert")).toContainText("Provider is temporarily unavailable");
  await expect(panel.getByLabel("Your request")).toHaveValue("Keep this scheduling request");
  await expect(panel.getByRole("button", { name: "Ask assistant" })).toBeEnabled();
});

test("mobile layout keeps workbench and assistant within the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your scheduling workspace" })).toBeVisible();
  const overflowing = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflowing).toBe(false);
  await page.getByLabel("Agent workspace").scrollIntoViewIfNeeded();
  await expect(page.getByRole("heading", { name: "Scheduling assistant" })).toBeVisible();
});
