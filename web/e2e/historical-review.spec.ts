import { expect, test, type Page } from "@playwright/test";
import type { HistoricalEvidenceRecord } from "../src/lib/historical-evidence";

// Browser-only fixtures: these tests never change the imported departmental archive.
const published: HistoricalEvidenceRecord = {
  id: "fictional-review-published", term: "2025FA", courseCode: "COMP 790", courseAliases: ["COMP 790"], section: "001", classNumber: "00123",
  title: "Fictional Review Course", instructorName: "Alex Exampleton", roomRaw: "FB007", roomName: "FB007", scheduleRaw: "MWF 10:00", notes: null,
  evidenceKind: "published_course_schedule", reviewStatus: "PENDING", sourceName: "Fictional archive fixture", sourceUrl: "https://example.invalid/fixture.csv",
  sourceHash: "a".repeat(64), sourceRow: 2, retrievedAt: "2026-11-26T12:00:00.000Z", reviewedAt: null, reviewedBy: null, reviewNote: null,
};

async function archive(page: Page, stale = false) {
  let records = [structuredClone(published), { ...structuredClone(published), id: "fictional-review-draft", title: "Fictional Draft Reference", evidenceKind: "historical_planning_draft" as const }];
  const saves: Record<string, unknown>[] = [];
  await page.route("**/api/planning/historical-evidence**", async (route) => {
    const request = route.request();
    if (request.method() === "PATCH") {
      const body = request.postDataJSON(); saves.push(body);
      if (stale) {
        records = records.map((record) => record.id === body.id ? { ...record, reviewStatus: "REJECTED", reviewedAt: "2026-12-02T12:00:00.000Z", reviewedBy: "other-reviewer@example.invalid", reviewNote: "Another fixture reviewer rejected this source." } : record);
        await route.fulfill({ status: 409, json: { error: "This source was reviewed by someone else. Reload history before saving." } }); return;
      }
      const review = { id: body.id, reviewStatus: body.reviewStatus, reviewNote: body.reviewNote, reviewedBy: "fixture-reviewer@example.invalid", reviewedAt: "2026-12-02T12:00:00.000Z" };
      records = records.map((record) => record.id === body.id ? { ...record, ...review } : record);
      await route.fulfill({ json: review }); return;
    }
    const params = new URL(request.url()).searchParams;
    const query = params.get("query")?.toLowerCase();
    const status = params.get("reviewStatus");
    const matching = records.filter((record) => (!query || record.title.toLowerCase().includes(query)) && (!status || record.reviewStatus === status));
    const offset = Number(params.get("offset") ?? 0), limit = Number(params.get("limit") ?? 25);
    await route.fulfill({ json: {
      total: records.length, matchedTotal: matching.length, records: matching.slice(offset, offset + limit), offset, limit, hasMore: offset + limit < matching.length,
      counts: { pending: records.filter((record) => record.reviewStatus === "PENDING").length, confirmed: records.filter((record) => record.reviewStatus === "CONFIRMED").length, rejected: records.filter((record) => record.reviewStatus === "REJECTED").length, planningDrafts: 1 },
      note: "Fictional browser fixtures; planning drafts remain reference-only.",
    } });
  });
  await page.goto("/#courses");
  await page.locator("summary").filter({ hasText: /^Teaching history/ }).click();
  await expect(page.getByLabel("Historical source search results")).toContainText("2 stored records");
  return saves;
}

test("a source review refreshes counts and preserves filters without leaving a stale preview", async ({ page }) => {
  const saves = await archive(page);
  await page.getByLabel("Course or instructor", { exact: true }).fill("Fictional Review");
  await page.getByLabel("Before term", { exact: true }).fill("2027SP");
  await page.getByRole("combobox", { name: "Review status", exact: true }).selectOption("PENDING");
  await page.getByRole("button", { name: "Search history", exact: true }).click();
  const results = page.getByLabel("Historical source search results");
  await expect(results).toContainText("1 matching source");
  await results.getByRole("button", { name: "Preview in a new term", exact: true }).click();
  await expect(page.getByLabel("New term preview from history")).toBeVisible();
  await results.getByRole("button", { name: "Review source", exact: true }).click();
  await expect(page.getByLabel("New term preview from history")).toHaveCount(0);
  const review = page.getByLabel("Review historical source", { exact: true });
  await review.getByRole("combobox", { name: "Review decision", exact: true }).selectOption("CONFIRMED");
  await review.getByRole("textbox", { name: "Review note", exact: true }).fill("Verified the literal course, instructor, room and source row.");
  await review.getByRole("button", { name: "Save review", exact: true }).click();
  await expect(results).toContainText("0 matching sources");
  await expect(results).toContainText("1 Pending review · 1 Confirmed");
  await expect(page.getByLabel("Course or instructor", { exact: true })).toHaveValue("Fictional Review");
  await expect(page.getByLabel("Before term", { exact: true })).toHaveValue("2027SP");
  await expect(page.getByRole("combobox", { name: "Review status", exact: true })).toHaveValue("PENDING");
  await expect(page.getByText("Review saved.", { exact: true })).toBeVisible();
  expect(saves).toEqual([{ id: published.id, reviewStatus: "CONFIRMED", reviewNote: "Verified the literal course, instructor, room and source row.", expectedStatus: "PENDING", expectedReviewedAt: null }]);
});

test("a stale source review cannot be retried until the current source is reloaded", async ({ page }) => {
  const saves = await archive(page, true);
  const article = page.getByRole("article").filter({ hasText: "Fictional Review Course" });
  await article.getByRole("button", { name: "Review source", exact: true }).click();
  const review = page.getByLabel("Review historical source", { exact: true });
  await review.getByRole("combobox", { name: "Review decision", exact: true }).selectOption("CONFIRMED");
  await review.getByRole("textbox", { name: "Review note", exact: true }).fill("My loaded source version was checked.");
  await review.getByRole("button", { name: "Save review", exact: true }).click();
  await expect(review.getByRole("alert")).toContainText("reviewed by someone else");
  await expect(review.getByRole("button", { name: "Save review", exact: true })).toBeDisabled();
  expect(saves).toHaveLength(1);
  await review.getByRole("button", { name: "Reload history", exact: true }).click();
  await expect(article).toContainText("Rejected");
  await expect(article.getByRole("button", { name: "Preview in a new term", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Historical source search results")).toContainText("1 Rejected");
});

test("confirming a planning draft keeps it reference-only on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await archive(page);
  const draft = page.getByRole("article").filter({ hasText: "Fictional Draft Reference" });
  await draft.getByRole("button", { name: "Review source", exact: true }).click();
  const review = page.getByLabel("Review historical source", { exact: true });
  await expect(review).toContainText("remains reference-only after confirmation");
  await review.getByRole("combobox", { name: "Review decision", exact: true }).selectOption("CONFIRMED");
  await review.getByRole("textbox", { name: "Review note", exact: true }).fill("Verified this is a tentative planning artifact, not a published schedule.");
  await review.getByRole("button", { name: "Save review", exact: true }).click();
  await expect(draft).toContainText("Confirmed");
  await expect(draft).toContainText("Historical planning draft · reference only");
  await expect(draft.getByRole("button", { name: "Preview in a new term", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
