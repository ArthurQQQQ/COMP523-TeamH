import { openBatchRoomProposals } from "./workspace-helpers";
import { test, expect } from "@playwright/test";

test("assistant searches course identity, reviews source evidence and summarizes rooms", async ({ page, request }) => {
  const inventoryResponse = await request.get("/api/planning/records");
  expect(inventoryResponse.ok()).toBe(true);
  const inventory = await inventoryResponse.json();
  expect(inventory.rooms.some((room: { name: string }) => room.name === "FB009")).toBe(true);
  await page.goto("/#assistant");
  const panel = page.getByLabel("Agent workspace");
  await expect(panel).toContainText("Tools mode");
  await panel.getByText("More tools", { exact: true }).click();
  await panel.getByLabel("Assistant task").selectOption("search");
  await panel.getByLabel("Your request").fill("COMP211");
  await panel.getByRole("button", { name: "Search courses", exact: true }).click();
  await expect(panel.getByRole("heading", { name: /Matching courses/ })).toBeVisible();
  await expect(panel).toContainText("COMP 211");
  await expect(panel).toContainText("Class Number");
  const courseSources = panel.getByLabel("Course search results");
  await courseSources.getByText("Identity and source aliases", { exact: true }).first().click();
  await expect(courseSources.getByText(/TWENTYFIVE_LIVE/).first()).toBeVisible();

  // A hidden search filter must not poison the next task.
  await panel.getByLabel("Assistant search term").fill("invalid");
  await panel.getByLabel("Assistant task").selectOption("conflicts");
  await panel.getByRole("button", { name: "Review conflicts", exact: true }).click();
  await expect(panel.getByRole("heading", { name: /Conflict source review/ })).toBeVisible();
  await expect(panel.getByRole("alert")).toBeHidden();
  const conflictSources = panel.getByLabel("Conflict source evidence");
  const firstPair = conflictSources.locator("article.conflict-pair").first();
  await expect(firstPair.locator(".conflict-source-time")).toHaveCount(2);
  await expect(firstPair.locator(".conflict-source-time").last()).toBeVisible();
  await expect(firstPair.getByText(/Source ID/).first()).toBeHidden();
  await firstPair.locator("details.conflict-row > summary").focus();
  await page.keyboard.press("Enter");
  await expect(conflictSources.getByText(/Source ID/).first()).toBeVisible();
  await expect(conflictSources.getByText(/Overlapping dates/).first()).toBeVisible();

  await panel.getByLabel("Assistant task").selectOption("rooms");
  await panel.getByRole("button", { name: "Show room statistics" }).click();
  await expect(panel.getByRole("heading", { name: /Recorded room inventory/ })).toBeVisible();
  await expect(panel).toContainText(`${inventory.rooms.length} rooms`);
  await expect(panel.getByText(/features unrecorded/).first()).toBeVisible();
});

test("admin records persist, repeated history is corrected and course links survive reopening", async ({ page, request }) => {
  const initial = await (await request.get("/api/planning/records")).json();
  const email = `faculty-${test.info().project.name}@example.invalid`;
  const existing = initial.instructors.find((p: { email: string }) => p.email === email);
  await page.goto("/#courses");
  await page.getByText("Instructor preferences, room records and history", { exact: true }).click();
  if (existing) await page.getByLabel("Instructor to edit").selectOption(existing.id);
  await page.getByLabel("Name", { exact: true }).fill(`Fictional faculty ${test.info().project.name}`);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Save instructor", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Scheduling record saved.");
  const records = await (await request.get("/api/planning/records")).json();
  const instructor = records.instructors.find((p: { email: string }) => p.email === `faculty-${test.info().project.name}@example.invalid`);
  const room = records.rooms.find((r: { name: string }) => r.name === "FB009");
  expect(instructor.id).toBeTruthy();

  const fact = { kind: "history", instructorId: instructor.id, roomId: room.id, term: "2025FA", classNumber: "00123", courseLabel: "Fictional historical topic", preferenceSatisfied: false };
  await page.getByLabel("Historical instructor").selectOption(instructor.id);
  await page.getByLabel("Historical room").selectOption(room.id);
  await page.getByLabel("Term", { exact: true }).fill(fact.term);
  await page.getByLabel("Class Number", { exact: true }).fill(fact.classNumber);
  await page.getByLabel("Course or topic", { exact: true }).fill(fact.courseLabel);
  await page.getByLabel("Preference satisfied").selectOption("no");
  await page.getByRole("button", { name: "Record historical assignment", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save historical assignment", exact: true })).toBeVisible();
  await expect(page.getByLabel("Historical instructor")).toHaveValue(instructor.id);
  await expect(page.getByLabel("Historical room")).toHaveValue(room.id);
  await expect(page.getByLabel("Preference satisfied")).toHaveValue("no");
  expect((await request.put("/api/planning/records", { data: { ...fact, preferenceSatisfied: true } })).ok()).toBe(true);
  const saved = await (await request.get("/api/planning/records")).json();
  const history = saved.history.filter((h: { instructorId: string }) => h.instructorId === instructor.id);
  expect(history).toHaveLength(1);
  expect(history[0]).toMatchObject({ classNumber: "00123", preferenceSatisfied: true });

  await page.getByLabel("Course identity query").fill("COMP211");
  await page.getByRole("button", { name: "Search stored courses" }).click();
  await expect(page.getByLabel("Course to link")).toBeVisible();
  await page.getByLabel("Linked instructor").selectOption(instructor.id);
  await page.getByRole("button", { name: "Save course instructor" }).click();
  await expect(page.getByRole("status")).toContainText("Scheduling record saved.");
  await page.reload();
  await page.getByText("Instructor preferences, room records and history", { exact: true }).click();
  await page.getByLabel("Course identity query").fill("COMP211");
  await page.getByRole("button", { name: "Search stored courses" }).click();
  await expect(page.getByLabel("Linked instructor")).toHaveValue(instructor.id);
});

test("fairness planning reads recorded preferences and exposes policy and teacher outcomes", async ({ page, request }) => {
  const records = await (await request.get("/api/planning/records")).json();
  const preferred = records.rooms.find((r: { name: string }) => r.name === "FB009");
  const teachers = [];
  for (const suffix of ["A", "B"]) {
    const email = `fairness-${suffix.toLowerCase()}-${test.info().project.name}@example.invalid`;
    const existing = records.instructors.find((p: { email: string }) => p.email === email);
    const response = await request.put("/api/planning/records", { data: { kind: "instructor", ...(existing ? { id: existing.id } : {}), email, name: `Fictional fairness ${suffix} ${test.info().project.name}`, preferredRoomIds: [preferred.id], requiredFeatures: [] } });
    expect(response.ok()).toBe(true);
    teachers.push(await response.json());
  }
  await request.put("/api/planning/records", { data: { kind: "history", instructorId: teachers[0].id, roomId: preferred.id, term: "2025FA", classNumber: "00789", courseLabel: "Fictional preference miss", preferenceSatisfied: false } });
  // These are new hypothetical requests. Do not reuse Class Numbers belonging to
  // stored demo seminars linked to another browser's fictional instructor.
  // Use a date outside those seminars' exact Jan 11 meeting, too.
  const csv = [
    "id,title,enrollment,days,start,end,startDate,endDate,term,instructorId",
    `fair-a,Fictional A,20,M,09:00,09:50,2027-01-25,2027-01-25,2027SP,${teachers[0].id}`,
    `fair-b,Fictional B,20,M,09:00,09:50,2027-01-25,2027-01-25,2027SP,${teachers[1].id}`,
  ].join("\n");
  await page.goto("/#semester-planning");
  await openBatchRoomProposals(page);
  await page.getByLabel("Course CSV", { exact: true }).fill(csv);
  await page.getByLabel("Semester allocation policy", { exact: true }).selectOption("balanced");
  const response = page.waitForResponse((r) => r.url().includes("/api/planning/semester") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Generate read-only draft" }).click();
  const draftResponse = await response;
  const draft = await draftResponse.json();
  expect(draftResponse.ok(), JSON.stringify(draft)).toBe(true);
  expect(draft.plan.summary.proposed).toBe(2);
  expect(draft.plan.assignments.find((a: { request: { id: string } }) => a.request.id === "fair-a").room.id).toBe(preferred.id);
  expect(draft.plan.instructorOutcomes).toHaveLength(2);
  await expect(page.getByText(/Policy · Balanced preferences/)).toBeVisible();
  await expect(page.getByText("Fictional A", { exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "test-results/agent-fairness-desktop.png", fullPage: true });
});

test("new tools and records fit a narrow mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#assistant");
  const panel = page.getByLabel("Agent workspace");
  await panel.getByText("More tools", { exact: true }).click();
  await panel.getByLabel("Assistant task").selectOption("rooms");
  await panel.getByRole("button", { name: "Show room statistics" }).click();
  await expect(panel.getByRole("heading", { name: /Recorded room inventory/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "test-results/agent-rooms-mobile.png", fullPage: true });
  await page.getByRole("navigation", { name: "Workspace navigation", exact: true }).getByText("More", { exact: true }).click();
  await page.getByRole("link", { name: "Courses", exact: true }).click();
  await page.getByText("Instructor preferences, room records and history", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Save instructor", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "test-results/agent-records-mobile.png", fullPage: true });
});
