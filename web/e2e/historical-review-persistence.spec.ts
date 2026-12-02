import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";

const enabled = process.env.RUN_HISTORICAL_REVIEW_E2E === "1";
const source = process.env.COMP523_HISTORICAL_REVIEW_DATABASE_URL ?? process.env.DATABASE_URL;
if (enabled) {
  if (!source) throw new Error("Set an explicit historical review fixture database URL.");
  const database = new URL(source);
  if (!["postgres:", "postgresql:"].includes(database.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) || database.port !== "55429" || !/^\/comp523_fullcore_[a-zA-Z0-9_]+_demo$/u.test(database.pathname)) {
    throw new Error("Historical review E2E requires a loopback port 55429 comp523_fullcore_*_demo database.");
  }
}

test("real source review persists confirm, reject and pending decisions with audits and immutable provenance", async ({ page, baseURL }, info) => {
  test.skip(!enabled, "Opt in with RUN_HISTORICAL_REVIEW_E2E=1 and an explicit disposable fullcore database.");
  test.setTimeout(60_000);
  const origin = new URL(baseURL!);
  expect(origin.protocol).toBe("http:");
  expect(["127.0.0.1", "localhost", "[::1]"]).toContain(origin.hostname);
  expect(origin.username || origin.password).toBe("");
  // This verifies mock calendars, Sheets off, and no model provider before any fixture write.
  const demo = await page.request.get("/api/demo-status");
  expect(demo.status()).toBe(200); expect(await demo.json()).toEqual({ demo: true });
  let accountResponse = await page.request.get("/api/account");
  if (accountResponse.status() === 403) {
    const login = await page.request.post("/api/demo/session", { headers: { Origin: origin.origin }, data: { account: "admin" } });
    expect(login.status()).toBe(200);
    accountResponse = await page.request.get("/api/account");
  }
  expect(accountResponse.status()).toBe(200);
  const account = await accountResponse.json();
  expect(account).toMatchObject({ email: "demo@localhost.invalid", role: "ADMIN" });
  const actor: string = account.email;
  const database = new PrismaClient({ datasources: { db: { url: source! } } });
  const identity = randomUUID();
  const marker = `fictional-history-review-${identity}`;
  // A hexadecimal UUID fragment such as "ddc4" is a valid course-search token.
  // Search a unique letters-only title while retaining the UUID as ownership identity.
  const queryToken = `Fictionalreview ${identity.replaceAll("-", "").replace(/[0-9a-f]/gu, (character) => String.fromCharCode(97 + Number.parseInt(character, 16)))}`;
  const importedBy = `${marker}@example.invalid`;
  const report: Record<string, unknown> = { marker, actor, decisions: [] };
  const auditWhere = { actorEmail: actor, action: "HISTORICAL_EVIDENCE_REVIEWED", details: { path: ["recordId"], equals: marker } };
  try {
    const original = await database.historicalCourseEvidence.create({ data: {
      id: marker, title: queryToken, term: "2025FA", courseCode: "COMP 790", courseCodeRaw: "COMP 790", courseAliases: ["COMP 790"], section: "001", classNumber: "00123",
      instructorName: "Fictional Review Instructor", instructorNameNormalized: "fictional instructor review", roomRaw: "FB007 (literal fixture room)", roomName: "FB007", scheduleRaw: "MWF 10:00",
      notes: "Fictional acceptance source; no real professor or room assignment.", evidenceKind: "published_course_schedule", sourceName: marker,
      sourceUrl: `https://example.invalid/${marker}.csv`, sourceHash: "a".repeat(64), sourceRow: 7, retrievedAt: new Date("2026-11-26T12:00:00Z"),
      rawEvidence: { literal: "Immutable fictional source", classNumber: "00123", sourceRow: 7 }, importedBy,
    } });
    // A UUID record visible through HTTP binds this server to the explicitly selected fixture DB.
    const binding = await page.request.get(`/api/planning/historical-evidence?query=${encodeURIComponent(queryToken)}&limit=100`);
    expect(binding.status()).toBe(200);
    expect((await binding.json()).records.map((record: { id: string }) => record.id)).toEqual([marker]);
    report.serverDatabaseBinding = true;
    await page.goto("/#courses");
    await page.locator("summary").filter({ hasText: /^Teaching history/ }).click();
    await page.getByLabel("Course or instructor", { exact: true }).fill(queryToken);
    await page.getByRole("button", { name: "Search history", exact: true }).click();
    const results = page.getByLabel("Historical source search results");
    await expect(results).toContainText("1 matching source");
    const article = results.getByRole("article").filter({ hasText: marker });
    const withoutReview = (row: typeof original) => {
      const { reviewStatus, reviewedBy, reviewedAt, reviewNote, ...provenance } = row;
      void reviewStatus; void reviewedBy; void reviewedAt; void reviewNote; return provenance;
    };
    let priorStatus = original.reviewStatus;
    let priorReviewedAt: string | null = null;
    for (const [index, decision] of (["CONFIRMED", "REJECTED", "PENDING"] as const).entries()) {
      await article.getByRole("button", { name: "Review source", exact: true }).click();
      const form = article.getByLabel("Review historical source", { exact: true });
      const note = `Fictional acceptance ${decision}: checked the literal fixture source row ${marker}.`;
      await form.getByRole("combobox", { name: "Review decision", exact: true }).selectOption(decision);
      await form.getByRole("textbox", { name: "Review note", exact: true }).fill(note);
      const [response] = await Promise.all([
        page.waitForResponse((result) => new URL(result.url()).pathname === "/api/planning/historical-evidence" && result.request().method() === "PATCH" && result.request().postDataJSON().id === marker),
        form.getByRole("button", { name: "Save review", exact: true }).click(),
      ]);
      expect(response.status()).toBe(200);
      expect(response.request().postDataJSON()).toEqual({ id: marker, reviewStatus: decision, reviewNote: note, expectedStatus: priorStatus, expectedReviewedAt: priorReviewedAt });
      await expect(form).toHaveCount(0);
      await expect(article).toContainText(decision === "CONFIRMED" ? "Confirmed" : decision === "REJECTED" ? "Rejected" : "Pending review");
      await expect(page.getByLabel("Course or instructor", { exact: true })).toHaveValue(queryToken);
      const persisted = await database.historicalCourseEvidence.findUniqueOrThrow({ where: { id: marker } });
      expect(persisted).toMatchObject({ reviewStatus: decision, reviewedBy: actor, reviewNote: note });
      expect(persisted.reviewedAt).not.toBeNull();
      if (priorReviewedAt) expect(persisted.reviewedAt!.getTime()).toBeGreaterThan(Date.parse(priorReviewedAt));
      expect(withoutReview(persisted)).toEqual(withoutReview(original));
      const audits = await database.accessAudit.findMany({ where: auditWhere, orderBy: { createdAt: "asc" } });
      expect(audits).toHaveLength(index + 1);
      expect(audits.map((audit) => audit.details)).toEqual(expect.arrayContaining([expect.objectContaining({
        recordId: marker,
        source: expect.objectContaining({ url: original.sourceUrl, hash: original.sourceHash, row: original.sourceRow, kind: original.evidenceKind }),
        before: expect.objectContaining({ reviewStatus: priorStatus, reviewedAt: priorReviewedAt }),
        after: expect.objectContaining({ reviewStatus: decision, reviewedBy: actor, reviewNote: note, reviewedAt: persisted.reviewedAt!.toISOString() }),
      })]));
      (report.decisions as unknown[]).push({ reviewStatus: decision, reviewedBy: persisted.reviewedBy, reviewedAt: persisted.reviewedAt, auditCount: audits.length, sourceUnchanged: true });
      priorStatus = persisted.reviewStatus; priorReviewedAt = persisted.reviewedAt!.toISOString();
      if (decision === "REJECTED") {
        await expect(article.getByRole("button", { name: "Preview in a new term", exact: true })).toHaveCount(0);
        const agent = await page.request.post("/api/planning/assistant", { data: { action: "history", message: queryToken } });
        expect(agent.status()).toBe(200);
        const payload = await agent.json();
        expect(payload).toMatchObject({ mode: "tools", historicalEvidence: { matchedTotal: 0, records: [] } });
        report.rejectedAbsentFromStaffAgent = true;
      }
    }
    report.audit = await database.accessAudit.findMany({ where: auditWhere, orderBy: { createdAt: "asc" } });
  } finally {
    try {
      // Exact UUID, importer, actor and JSON recordId keep cleanup outside the real archive.
      await database.historicalCourseEvidence.deleteMany({ where: { id: marker, importedBy } });
      await database.accessAudit.deleteMany({ where: auditWhere });
      const cleaned = { records: await database.historicalCourseEvidence.count({ where: { id: marker, importedBy } }), audits: await database.accessAudit.count({ where: auditWhere }) };
      report.cleaned = cleaned;
      expect(cleaned).toEqual({ records: 0, audits: 0 });
    } finally {
      await info.attach("historical-review-persistence.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
      await database.$disconnect();
    }
  }
});
