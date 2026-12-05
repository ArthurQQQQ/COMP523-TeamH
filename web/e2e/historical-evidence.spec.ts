import { test, expect, type Page } from "@playwright/test";

// Prerequisite: an operator imports the pending history into the isolated demo database.
// The archive is not distributed in the repository or seeded by CI.
test.skip(process.env.COMP523_HISTORY_E2E !== "true", "Requires an operator-imported 336-record archive in the disposable demo database; enable COMP523_HISTORY_E2E=true after import.");
// These cases read real server records and drafts; they never call a model provider.
test.use({ video: { mode: "on", size: { width: 1280, height: 720 } } });

async function openHistory(page: Page) {
  await page.goto("/#courses");
  await page.locator("summary").filter({ hasText: /^Teaching history/ }).click();
  await expect(page.getByLabel("Historical source search results")).toContainText("336 stored records");
}
async function search(page: Page, query: string) {
  await page.getByLabel("Course or instructor", { exact: true }).fill(query);
  await page.getByRole("button", { name: "Search history", exact: true }).click();
}

test("the imported archive keeps all 336 pending sources, source rows and old term-scoped Class Numbers", async ({ page }) => {
  await openHistory(page);
  await expect(page.getByLabel("Historical source search results")).toContainText("336 Pending review");
  await expect(page.getByLabel("Historical source search results")).toContainText("52 planning drafts");
  await search(page, "COMP541 Montek");
  const results = page.getByLabel("Historical source search results");
  await expect(results).toContainText("3 matching sources");
  const old = results.getByRole("article").filter({ hasText: "2023SP" });
  await old.getByText("Source details", { exact: true }).click();
  await expect(old).toContainText("Historical Class Number 3362");
  await expect(old.getByRole("link")).toHaveAttribute("href", /^https:\/\/docs\.google\.com\//);
});

test("pending teaching history affects a read-only room draft only after explicit opt-in", async ({ page }, testInfo) => {
  await openHistory(page);
  await search(page, "COMP541 Montek");
  await page.getByRole("button", { name: "Preview in a new term", exact: true }).first().click();
  const form = page.getByLabel("New term preview from history");
  await expect(form.getByLabel("Enrollment", { exact: true })).toHaveValue("");
  await expect(form.getByLabel("Use pending published history", { exact: true })).not.toBeChecked();
  await form.getByLabel("Target term", { exact: true }).fill("2027SP");
  await form.getByLabel("Enrollment", { exact: true }).fill("20");
  await form.getByLabel("Start date", { exact: true }).fill("2027-01-11");
  await form.getByLabel("End date", { exact: true }).fill("2027-01-15");
  await form.getByLabel("Start time", { exact: true }).fill("13:25");
  await form.getByLabel("End time", { exact: true }).fill("14:15");
  for (const day of ["Mon", "Wed", "Fri"]) await form.getByLabel(day, { exact: true }).check();
  const post = () => page.waitForResponse((response) => response.url().endsWith("/api/planning/historical-preview") && response.request().method() === "POST");
  const firstPending = post();
  await form.getByRole("button", { name: "Preview room assignment", exact: true }).click();
  const first = await firstPending;
  expect(first.ok()).toBe(true);
  expect(first.request().postDataJSON()).not.toHaveProperty("classNumber");
  const withoutPending = await first.json();
  expect(withoutPending.plan.policy).toBe("teaching-continuity");
  expect(withoutPending.plan.assignments[0].room.name).toBe("FB008");
  const proposed = form.getByLabel("Proposed rooms", { exact: true });
  await proposed.scrollIntoViewIfNeeded();
  await expect(proposed.getByText("FB008", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("without-pending.png") });
  await form.getByLabel("Use pending published history", { exact: true }).check();
  const secondPending = post();
  await form.getByRole("button", { name: "Preview room assignment", exact: true }).click();
  const second = await secondPending;
  expect(second.ok()).toBe(true);
  const withPending = await second.json();
  expect(withPending.plan.policy).toBe("historical-evidence");
  expect(withPending.plan.assignments[0].room.name).toBe("FB007");
  expect(withPending.historicalEvidence[0]).toMatchObject({ confirmedRoomNames: [], pendingRoomNames: ["FB007"] });
  await expect(form).toContainText("FB007");
  await expect(form).toContainText(/pending/i);
  await expect(form).toContainText("Draft only. No rooms reserved.");
  await proposed.getByText("Why this room?", { exact: true }).click();
  await expect(proposed.getByText(/PENDING published schedule/)).toBeVisible();
  await proposed.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("pending-history-reasons.png") });
});

test("tentative planning records stay reference-only on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHistory(page);
  await search(page, "COMP89 Montek");
  const results = page.getByLabel("Historical source search results");
  await expect(results).toContainText("Historical planning draft");
  await expect(results).toContainText("Pending review");
  await expect(results.getByRole("button", { name: "Preview in a new term", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the Assistant can search actual sourced history without CSV or a model", async ({ page }) => {
  await page.goto("/#assistant");
  const panel = page.getByLabel("Agent workspace");
  await panel.getByText("More tools", { exact: true }).click();
  await panel.getByLabel("Assistant task", { exact: true }).selectOption("history");
  await panel.getByLabel("Your request", { exact: true }).fill("COMP541 Montek");
  await panel.getByLabel("Assistant search term", { exact: true }).fill("2027SP");
  await panel.getByRole("button", { name: "Search teaching history", exact: true }).click();
  await expect(panel).toContainText("3 history sources found");
  await expect(panel).toContainText("Pending review");
  await expect(panel).toContainText("FB007");
  await expect(panel.getByLabel("Course requests CSV", { exact: true })).toBeHidden();
});
