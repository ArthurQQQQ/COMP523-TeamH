import { openBatchRoomProposals } from "./workspace-helpers";
import { test, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { randomInt, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { CourseSearchResult } from "../src/lib/scheduling-records";
import type { SemesterPreview } from "../src/services/semester-planning";
import { parseCsv } from "../src/integrations/twentyfive-live/export-file";

// Real local routes only. Global setup requires the isolated, model-off demo.
// Fictional records belong to this disposable database; no external source is written.
const policies = [
  { value: "balanced", label: "Balanced preferences" },
  { value: "continuity", label: "Preserve room continuity" },
  { value: "teaching-continuity", label: "Verified teaching continuity" },
  { value: "historical-evidence", label: "Historical evidence (pending advisory)" },
] as const;

function csvText(rows: (string | number)[][]) {
  return rows.map((row) => row.map((value) => {
    const text = String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }).join(",")).join("\n");
}

async function saveRecord(request: APIRequestContext, data: Record<string, unknown>) {
  const response = await request.put("/api/planning/records", { data });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

test("all four semester policies execute through the UI and CSV retains teacher outcomes and unresolved requests", async ({ page, request }, testInfo) => {
  const marker = randomUUID().slice(0, 8);
  const recordsResponse = await request.get("/api/planning/records");
  expect(recordsResponse.ok()).toBe(true);
  const records = await recordsResponse.json();
  const room = records.rooms.find((item: { name: string }) => item.name === "FB009");
  expect(room).toBeTruthy();
  const teacherName = `Fictional core planner ${marker}`;
  const teacher = await saveRecord(request, {
    kind: "instructor", name: teacherName, email: `core-planning-${marker}@example.invalid`,
    preferredRoomIds: [room.id], requiredFeatures: [],
  });
  const title = `Fictional core seminar, "review" ${marker}`;
  await saveRecord(request, {
    kind: "history", instructorId: teacher.id, roomId: room.id, term: "2025FA",
    classNumber: String(randomInt(70_000_000, 89_999_999)), courseLabel: title,
    courseCode: "COMP790", courseTopic: title, preferenceSatisfied: false,
    evidenceSource: `Fictional Playwright acceptance ${marker}`, verified: true,
  });
  const assignedId = `core-fit-${marker}`;
  const unassignedId = `core-large-${marker}`;
  const largeTitle = `Fictional core oversized lecture ${marker}`;
  const csv = csvText([
    ["id", "title", "enrollment", "days", "start", "end", "startDate", "endDate", "term", "instructorId", "courseCode", "courseTopic"],
    [assignedId, title, 20, "M", "06:00", "06:50", "2027-02-22", "2027-02-22", "2027SP", teacher.id, "COMP790", title],
    [unassignedId, largeTitle, 10001, "M", "07:00", "07:50", "2027-02-22", "2027-02-22", "2027SP", teacher.id, "COMP790", largeTitle],
  ]);
  await page.goto("/#semester-planning");
  await openBatchRoomProposals(page);
  await page.getByLabel("Course CSV", { exact: true }).fill(csv);

  // Catches a selector that silently falls back to balanced, dropped unresolved rows,
  // missing outcome accounting, and incomplete/incorrectly escaped CSV exports.
  for (const policy of policies) {
    await test.step(`select and execute ${policy.value}`, async () => {
      await page.getByLabel("Semester allocation policy", { exact: true }).selectOption(policy.value);
      const pending = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/planning/semester" && response.request().method() === "POST");
      await page.getByRole("button", { name: "Generate read-only draft", exact: true }).click();
      const response = await pending;
      expect(response.ok(), await response.text()).toBe(true);
      expect(response.request().postDataJSON()).toMatchObject({ csv, policy: policy.value });
      const preview = await response.json() as SemesterPreview;
      expect(preview.plan.policy).toBe(policy.value);
      expect(preview.plan.summary).toEqual({ requested: 2, proposed: 1, unassigned: 1 });
      expect(preview.plan.assignments[0]).toMatchObject({ request: { id: assignedId }, room: { id: room.id, name: "FB009", capacity: 80 } });
      expect(preview.plan.unassigned[0]).toMatchObject({ request: { id: unassignedId, enrollment: 10001 } });
      expect(preview.plan.unassigned[0].reasons.join(" ")).toContain("capacity for 10001 students");
      const expectedOutcome = {
        instructorId: teacher.id, name: teacherName, requested: 2, assigned: 1,
        preferencesMet: 1, preferenceMisses: 1, historyMisses: 1, hasPreferences: true,
      };
      expect(preview.plan.instructorOutcomes).toEqual([expectedOutcome]);
      expect(preview.coverage.every((item) => item.status === "unknown")).toBe(true);

      const insights = page.getByRole("region", { name: "Allocation policy and instructor outcomes", exact: true });
      await expect(insights).toContainText(`Policy · ${policy.label}`);
      const outcome = insights.locator(".instructor-outcomes > li");
      await expect(outcome).toHaveCount(1);
      await expect(outcome).toContainText(teacherName);
      await expect(outcome).toContainText("1/2 assigned");
      await expect(outcome).toContainText("1 preferences met, 1 missed");
      await expect(outcome).toContainText("1 recorded historical misses");
      await expect(page.getByText(`${largeTitle} (${unassignedId})`, { exact: true })).toBeVisible();
      await expect(page.getByText("Draft proposals only. No rooms have been reserved.", { exact: true })).toBeVisible();
      const proposal = page.getByRole("row").filter({ has: page.getByText(title, { exact: true }) });
      await proposal.getByText("View reasoning", { exact: true }).click();
      await expect(proposal).toContainText("Matches the recorded room and building preferences.");
      if (policy.value === "teaching-continuity" || policy.value === "historical-evidence") {
        await expect(proposal).toContainText("CONFIRMED continuity evidence");
      }

      const pendingDownload = page.waitForEvent("download");
      await page.getByRole("button", { name: "Download CSV", exact: true }).click();
      const download = await pendingDownload;
      expect(download.suggestedFilename()).toMatch(/^semester-review-\d{4}-\d{2}-\d{2}\.csv$/);
      const [headers, ...rows] = parseCsv(await readFile((await download.path())!, "utf8"));
      expect(rows).toHaveLength(2);
      expect(headers).toEqual(expect.arrayContaining(["request_id", "title", "proposed_room", "status", "coverage", "reasons", "allocation_policy", "instructor_outcomes"]));
      const exported = rows.map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index]])));
      const fit = exported.find((row) => row.request_id === assignedId)!;
      const unresolved = exported.find((row) => row.request_id === unassignedId)!;
      expect(fit).toMatchObject({ title, enrollment: "20", proposed_room: "FB009", recorded_capacity: "80", status: "DRAFT", coverage: "unknown", allocation_policy: policy.value, term: "2027SP", instructor_id: teacher.id, google_mode: "mock", "25live_mode": "mock" });
      expect(unresolved).toMatchObject({ title: largeTitle, enrollment: "10001", proposed_room: "", recorded_capacity: "", status: "UNASSIGNED", coverage: "unknown", allocation_policy: policy.value });
      expect(unresolved.reasons).toContain("capacity for 10001 students");
      for (const row of exported) expect(JSON.parse(row.instructor_outcomes)).toEqual([expectedOutcome]);
      await testInfo.attach(`policy-${policy.value}.json`, { body: JSON.stringify(preview, null, 2), contentType: "application/json" });
    });
  }
  const after = await (await request.get("/api/schedule")).json();
  // Scope read-only evidence to this test's requests: other acceptance files may
  // legitimately create their own isolated fixtures in the shared demo database.
  expect(after.meetings.some((meeting: { course: { title: string } }) => [title, largeTitle].includes(meeting.course.title))).toBe(false);
  expect(after.reservations.some((reservation: { title: string }) => [title, largeTitle].includes(reservation.title))).toBe(false);
});

const annualHeader = ["Event Name", "Day", "Setup", "Event Start", "Event End", "Takedown", "Location", "Exp. Head Count", "Reg. Head Count", "Event Title", "Event Type", "Organization"];

async function importFictionalCourses(request: APIRequestContext, year: number, csv: string, marker: string) {
  const input = { year, csv, filename: `fictional-core-identities-${year}-${marker}.csv` };
  const preview = await request.post("/api/imports/annual-csv", { data: { action: "preview", ...input } });
  expect(preview.ok(), await preview.text()).toBe(true);
  const imported = await request.post("/api/imports/annual-csv", { data: { action: "import", ...input, previewDigest: (await preview.json()).digest } });
  expect(imported.ok(), await imported.text()).toBe(true);
}

async function searchThroughUi(page: Page, panel: Locator, query: string, term = ""): Promise<CourseSearchResult> {
  await panel.getByLabel("Your request", { exact: true }).fill(query);
  await panel.getByLabel("Assistant search term", { exact: true }).fill(term);
  const pending = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/planning/assistant" && response.request().method() === "POST");
  await panel.getByRole("button", { name: "Search courses", exact: true }).click();
  const response = await pending;
  expect(response.ok(), await response.text()).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({ action: "search", message: query, ...(term ? { term } : {}) });
  const result = (await response.json()).courses as CourseSearchResult;
  await expect(panel.getByRole("heading", { name: `Matching courses (${result.total})`, exact: true })).toBeVisible();
  return result;
}

test("search UI keeps numeric Class Numbers term-scoped and same-code special topics distinct", async ({ page, request }, testInfo) => {
  const marker = randomUUID().slice(0, 8);
  const classNumber = String(randomInt(70_000_000, 79_999_999));
  const otherClassNumber = String(randomInt(80_000_000, 89_999_999));
  const scheduleResponse = await request.get("/api/schedule");
  expect(scheduleResponse.ok()).toBe(true);
  const schedule = await scheduleResponse.json();
  const occupied = new Set(schedule.meetings.filter((meeting: { course: { code: string; term: string } }) => meeting.course.code === "COMP 790" && ["2025FA", "2026FA"].includes(meeting.course.term)).map((meeting: { course: { section: string } }) => meeting.course.section));
  const sections = Array.from({ length: 700 }, (_, index) => String(index + 100)).filter((section) => !occupied.has(section));
  expect(sections.length).toBeGreaterThanOrEqual(2);
  const [section, otherSection] = sections;
  const priorTitle = `Fictional core prior topic ${marker}`;
  const graphTitle = `Fictional core graph topic ${marker}`;
  const languageTitle = `Fictional core language topic ${marker}`;
  await importFictionalCourses(request, 2025, csvText([
    annualHeader,
    [`COMP 790 ${section} ${classNumber} 2259`, "11/3/2025", "", "5:00 AM", "5:50 AM", "", "SN-FB009", 20, 20, priorTitle, "Class", "Fictional Playwright acceptance"],
  ]), marker);
  await importFictionalCourses(request, 2026, csvText([
    annualHeader,
    [`COMP 790 ${section} ${classNumber} 2269`, "11/2/2026", "", "5:00 AM", "5:50 AM", "", "SN-FB009", 20, 20, graphTitle, "Class", "Fictional Playwright acceptance"],
    [`COMP 790 ${otherSection} ${otherClassNumber} 2269`, "11/2/2026", "", "6:00 AM", "6:50 AM", "", "SN-FB008", 20, 20, languageTitle, "Class", "Fictional Playwright acceptance"],
  ]), marker);

  await page.goto("/#assistant");
  const panel = page.getByLabel("Agent workspace", { exact: true });
  await expect(panel).toContainText("Tools mode");
  await panel.getByText("More tools", { exact: true }).click();
  await panel.getByLabel("Assistant task", { exact: true }).selectOption("search");
  const results = panel.getByLabel("Course search results", { exact: true });

  // Catches loss of term filtering, topic conflation, or Class Number aliases
  // incorrectly returning a different same-code offering.
  const acrossTerms = await searchThroughUi(page, panel, classNumber);
  expect(acrossTerms.total).toBe(2);
  expect(acrossTerms.courses.map((course) => course.term).sort()).toEqual(["2025FA", "2026FA"]);
  expect(new Set(acrossTerms.courses.map((course) => course.id)).size).toBe(2);
  await expect(results.getByRole("article")).toHaveCount(2);
  await expect(results).toContainText(priorTitle);
  await expect(results).toContainText(graphTitle);
  await expect(results).not.toContainText(languageTitle);

  for (const expected of [{ term: "2025FA", title: priorTitle }, { term: "2026FA", title: graphTitle }]) {
    const found = await searchThroughUi(page, panel, classNumber, expected.term);
    expect(found.total).toBe(1);
    expect(found.courses[0]).toMatchObject({ term: expected.term, classNumber, code: "COMP 790", section, title: expected.title });
    await expect(results.getByRole("article")).toHaveCount(1);
    await expect(results).toContainText(expected.title);
    await expect(results).toContainText(`${expected.term} · Class Number ${classNumber}`);
  }

  const sameCode = await searchThroughUi(page, panel, "COMP790", "2026FA");
  const ownTopics = sameCode.courses.filter((course) => [graphTitle, languageTitle].includes(course.title));
  expect(ownTopics).toHaveLength(2);
  expect(new Set(ownTopics.map((course) => course.id)).size).toBe(2);
  const graph = ownTopics.find((course) => course.title === graphTitle)!;
  const language = ownTopics.find((course) => course.title === languageTitle)!;
  expect(graph).toMatchObject({ classNumber, section, code: "COMP 790" });
  expect(language).toMatchObject({ classNumber: otherClassNumber, section: otherSection, code: "COMP 790" });
  await expect(results.getByRole("article").filter({ hasText: marker })).toHaveCount(2);

  for (const expected of [{ title: graphTitle, id: graph.id, number: classNumber }, { title: languageTitle, id: language.id, number: otherClassNumber }]) {
    const found = await searchThroughUi(page, panel, expected.title, "2026FA");
    expect(found.total).toBe(1);
    expect(found.courses[0]).toMatchObject({ id: expected.id, title: expected.title, classNumber: expected.number });
    await expect(results.getByRole("article")).toHaveCount(1);
    await expect(results).toContainText(expected.title);
    await results.getByText("Identity and source aliases", { exact: true }).click();
    await expect(results).toContainText(`Record ID ${expected.id}`);
    await expect(results).toContainText(`Class Number ${expected.number}`);
    await expect(results).toContainText("TWENTYFIVE_LIVE");
  }
  await testInfo.attach("fictional-term-topic-identities.json", { body: JSON.stringify({ acrossTerms, ownTopics }, null, 2), contentType: "application/json" });
});
