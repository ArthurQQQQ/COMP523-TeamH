import { beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ findMany: vi.fn(), findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { historicalCourseEvidence: db } }));
import bundle from "../../fixtures/history/unc-cs-2026-11-26.json";
import { findHistoricalRoomEvidence, getHistoricalEvidence, searchAgentHistoricalEvidence, searchHistoricalEvidence, searchPublishedHistoricalEvidence } from "./historical-evidence";
const row = (change = {}) => ({ id: "source-a", term: "2026SP", courseCode: "COMP 541", courseCodeRaw: "COMP 541", courseAliases: ["COMP 541"], section: "001", classNumber: "00123", title: "Digital Logic", instructorName: "SINGH, MONTEK", instructorNameNormalized: "montek singh", roomRaw: "FB-F007 (50 seats)", roomName: "FB007", scheduleRaw: "T/Th", notes: null, evidenceKind: "published_course_schedule", reviewStatus: "PENDING", sourceName: "spring2026", sourceUrl: "https://example.invalid/history.csv", sourceHash: "a".repeat(64), sourceRow: 2, retrievedAt: new Date("2026-11-26T12:00:00Z"), rawEvidence: {}, reviewedAt: null, reviewedBy: null, reviewNote: null, ...change });
beforeEach(() => { vi.resetAllMocks(); db.findMany.mockResolvedValue([row()]); db.findUnique.mockResolvedValue(row()); });

describe("historical evidence search", () => {
  it("returns pending provenance and global counts with real filtered pagination", async () => {
    db.findMany.mockResolvedValue([row(), row({ id: "confirmed", reviewStatus: "CONFIRMED" }), row({ id: "draft", courseCode: "COMP 790", courseAliases: ["COMP 790"], evidenceKind: "historical_planning_draft" }), row({ id: "rejected", reviewStatus: "REJECTED" })]);
    const result = await searchHistoricalEvidence({ courseCode: "comp541", offset: 1, limit: 1 });
    expect(result).toMatchObject({ total: 4, matchedTotal: 3, counts: { pending: 2, confirmed: 1, rejected: 1, planningDrafts: 1 }, offset: 1, limit: 1, hasMore: true });
    expect(result.records).toHaveLength(1);
    expect(result.records[0].sourceUrl).toBe("https://example.invalid/history.csv");
    expect(result.note).toMatch(/pending/i);
    expect((await searchHistoricalEvidence({}))).toMatchObject({ offset: 0, limit: 25, matchedTotal: 4 });
  });
  it("finds a course+teacher free-text query with comma name order and exact topic filters", async () => {
    db.findMany.mockResolvedValue([row(), row({ id: "topic", courseCode: "COMP 790", courseAliases: ["COMP 790"], title: "Special Topics: Natural Language Processing" }), row({ id: "other-topic", courseCode: "COMP 790", courseAliases: ["COMP 790"], title: "Vision" })]);
    expect((await searchHistoricalEvidence({ query: "Montek Singh COMP541" })).records.map((r) => r.id)).toEqual(["source-a"]);
    expect((await searchHistoricalEvidence({ courseCode: "COMP790", topic: "natural  language processing", beforeTerm: "2027SP" })).records.map((r) => r.id)).toEqual(["topic"]);
    expect((await searchHistoricalEvidence({ instructorName: "Montek Singh", term: "2026SP", reviewStatus: "PENDING" })).matchedTotal).toBe(3);
  });
  it("rejects malformed and forged lookup fields before reading", async () => {
    for (const input of [{ courseCode: "00123" }, { term: "2026" }, { offset: -1 }, { limit: 101 }, { limit: 1.5 }, { instructorId: "forged" }, { beforeTerm: "2027SP", term: "2027FA" }]) await expect(searchHistoricalEvidence(input)).rejects.toMatchObject({ status: 400 });
    expect(db.findMany).not.toHaveBeenCalled();
  });
  it("gets one source record and distinguishes missing from invalid IDs", async () => {
    expect(await getHistoricalEvidence("source-a")).toMatchObject({ id: "source-a", retrievedAt: "2026-11-26T12:00:00.000Z" });
    db.findUnique.mockResolvedValue(null);
    await expect(getHistoricalEvidence("absent")).rejects.toMatchObject({ status: 404 });
    await expect(getHistoricalEvidence(" ")).rejects.toMatchObject({ status: 400 });
  });
  it("fails closed rather than silently paging an incomplete database read", async () => {
    db.findMany.mockResolvedValue(Array.from({ length: 50_001 }, (_, index) => row({ id: String(index) })));
    await expect(searchHistoricalEvidence({})).rejects.toMatchObject({ status: 400 });
  });
});

describe("server historical room evidence", () => {
  it("keeps pending and confirmed earlier published full-name facts, excluding drafts, rejects and later records", async () => {
    db.findMany.mockResolvedValue([row(), row({ id: "confirmed", reviewStatus: "CONFIRMED" }), row({ id: "draft", evidenceKind: "historical_planning_draft" }), row({ id: "rejected", reviewStatus: "REJECTED" }), row({ id: "same", term: "2027SP" }), row({ id: "future", term: "2027FA" }), row({ id: "initial", instructorName: "M. Singh" }), row({ id: "other-code", courseCode: "COMP 542", courseAliases: ["COMP 542"] })]);
    const records = await findHistoricalRoomEvidence({ courseCode: "comp541", instructorName: "Montek Singh", targetTerm: "2027SP" });
    expect(records.map((record) => [record.id, record.reviewStatus])).toEqual([["source-a", "PENDING"], ["confirmed", "CONFIRMED"]]);
    expect(records[0]).not.toHaveProperty("preferenceMisses");
  });
  it("requires exact special topics and preserves explicit combined aliases without fuzzy honors matching", async () => {
    db.findMany.mockResolvedValue([row({ id: "topic", courseCode: "COMP 790", courseAliases: ["COMP 790"], title: "Special Topics: NLP" }), row({ id: "other", courseCode: "COMP 790", courseAliases: ["COMP 790"], title: "Vision" }), row({ id: "combined", courseCode: null, courseAliases: ["COMP 283", "COMP 283H"] }), row({ id: "honors", courseCode: "COMP 283H", courseAliases: ["COMP 283H"] })]);
    expect(await findHistoricalRoomEvidence({ courseCode: "COMP790", instructorName: "Montek Singh", targetTerm: "2027SP" })).toEqual([]);
    expect((await findHistoricalRoomEvidence({ courseCode: "COMP790", topic: "nlp", instructorName: "Montek Singh", targetTerm: "2027SP" })).map((record) => record.id)).toEqual(["topic"]);
    expect((await findHistoricalRoomEvidence({ courseCode: "COMP283", instructorName: "Montek Singh", targetTerm: "2027SP" })).map((record) => record.id)).toEqual(["combined"]);
  });
});


describe("actual already-imported source compatibility", () => {
  const stored = (id: string) => {
    const raw = bundle.records.find((source) => source.recordId === id)!;
    return row({ id: raw.recordId, term: raw.term, courseCode: raw.courseCode, courseCodeRaw: raw.courseCodeRaw, courseAliases: [raw.courseCode], section: raw.sectionRaw, classNumber: raw.classNumber, title: raw.title, instructorName: raw.instructorNameRaw, notes: raw.planningNoteRaw, evidenceKind: raw.evidenceKind, rawEvidence: raw });
  };
  it("derives read aliases for existing immutable source rows without requiring reimport or duplicating facts", async () => {
    db.findMany.mockResolvedValue([stored("96559c3822af01b3e0407ed7"), stored("b1b81d2d1371996e0cb5a39d")]);
    db.findUnique.mockResolvedValue(stored("96559c3822af01b3e0407ed7"));
    const result = await searchHistoricalEvidence({ courseCode: "COMP790" });
    expect(result).toMatchObject({ total: 2, matchedTotal: 2, counts: { pending: 2, planningDrafts: 1 } });
    expect(result.records.map((record) => record.courseAliases)).toEqual([["COMP 590", "COMP 790"], ["COMP 590", "COMP 790"]]);
    expect(await getHistoricalEvidence("96559c3822af01b3e0407ed7")).toMatchObject({ section: "132", classNumber: "12217", courseAliases: ["COMP 590", "COMP 790"] });
    const evidence = await findHistoricalRoomEvidence({ courseCode: "COMP790", topic: "Topic: Formal Methods + Security", instructorName: "Cynthia Sturton", targetTerm: "2027SP" });
    expect(evidence.map((record) => record.id)).toEqual(["96559c3822af01b3e0407ed7"]);
  });
  it("keeps actual team and placeholder labels visible but never returns them as one teacher's room evidence", async () => {
    const ids = ["6ffad59b28f69963d07a2842", "796c60a8cc6b261159b1bcd2", "1dc8d3d3bb2d8c881f6e2166"];
    const rows = ids.map(stored); db.findMany.mockResolvedValue(rows);
    expect((await searchHistoricalEvidence({})).records.map((record) => record.instructorName)).toEqual(["FUCHS, HENRY; MARKS, RICHARD", "SNOEYINK,JACK & CHAKRABORTY, SAMARJIT", "To Be Announced"]);
    for (const source of rows) {
      expect(await findHistoricalRoomEvidence({ courseCode: source.courseCode, topic: source.title, instructorName: source.instructorName, targetTerm: "2027SP" })).toEqual([]);
    }
    db.findMany.mockResolvedValue([row({ instructorName: "Montek Singh and Richard Marks" })]);
    expect(await findHistoricalRoomEvidence({ courseCode: "COMP541", instructorName: "Montek Singh", targetTerm: "2027SP" })).toEqual([]);
  });
});


describe("Faculty published-history projection", () => {
  it("filters drafts and rejected observations before counts/pagination, without reviewer metadata", async () => {
    db.findMany.mockResolvedValue([row({ id: "private-draft", evidenceKind: "historical_planning_draft" }), row({ id: "public-first", reviewedBy: "private-reviewer@unc.edu", reviewNote: "Private review note" }), row({ id: "public-second", reviewStatus: "CONFIRMED" }), row({ id: "rejected", reviewStatus: "REJECTED" })]);
    const result = await searchPublishedHistoricalEvidence({ limit: 1 });
    expect(result).toMatchObject({ total: 2, matchedTotal: 2, hasMore: true, counts: { pending: 1, confirmed: 1, rejected: 0, planningDrafts: 0 } });
    expect(result.records.map((record) => record.id)).toEqual(["public-first"]);
    expect(result.records[0].reviewStatus).toBe("PENDING");
    expect(JSON.stringify(result)).not.toMatch(/private-draft|private-reviewer|Private review note|reviewedBy|reviewNote/);
    expect((await searchPublishedHistoricalEvidence({ limit: 1, offset: 1 })).records.map((record) => record.id)).toEqual(["public-second"]);
  });
});

describe("staff Agent historical evidence projection", () => {
  it("excludes rejected sources before counts and paging while retaining explicit draft labels for reference", async () => {
    db.findMany.mockResolvedValue([row({ id: "rejected", reviewStatus: "REJECTED" }), row({ id: "draft", evidenceKind: "historical_planning_draft", reviewStatus: "CONFIRMED" }), row({ id: "published" })]);
    const result = await searchAgentHistoricalEvidence({ limit: 1 });
    expect(result).toMatchObject({ total: 2, matchedTotal: 2, hasMore: true, counts: { pending: 1, confirmed: 1, rejected: 0, planningDrafts: 1 } });
    expect(result.records[0]).toMatchObject({ id: "draft", evidenceKind: "historical_planning_draft", reviewStatus: "CONFIRMED" });
    expect((await searchAgentHistoricalEvidence({ reviewStatus: "REJECTED" })).records).toEqual([]);
    expect((await searchHistoricalEvidence({ reviewStatus: "REJECTED" })).records.map((record) => record.id)).toEqual(["rejected"]);
  });
});
