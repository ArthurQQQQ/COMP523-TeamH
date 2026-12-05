import { describe, expect, it } from "vitest";
import { normalizeHistoricalInstructorName, parseHistoricalEvidenceBundle } from "./historical-evidence";
import * as historical from "./historical-evidence";
import bundle from "../../fixtures/history/unc-cs-2026-11-26.json";

describe("historical evidence source interpretation", () => {
  it("matches reordered full names without merging nicknames, initials, or additional name tokens", () => {
    expect(normalizeHistoricalInstructorName("  ＳＩＮＧＨ, MONTEK ")).toBe("montek singh");
    expect(normalizeHistoricalInstructorName("Montek Singh")).toBe("montek singh");
    expect(normalizeHistoricalInstructorName("M. Singh")).not.toBe("montek singh");
    expect(normalizeHistoricalInstructorName("Nick Smith")).not.toBe(normalizeHistoricalInstructorName("Nicholas Smith"));
    expect(normalizeHistoricalInstructorName("Jack S Snoeyink")).not.toBe(normalizeHistoricalInstructorName("Jack Snoeyink"));
  });
  it("preserves the exact 336 source rows, all pending, including 52 planning drafts", () => {
    const rows = parseHistoricalEvidenceBundle(bundle);
    expect(rows).toHaveLength(336);
    expect(rows.filter((row) => row.reviewStatus === "PENDING")).toHaveLength(336);
    expect(rows.filter((row) => row.evidenceKind === "historical_planning_draft")).toHaveLength(52);
    expect(Object.fromEntries(["spring2023", "fall2023", "spring2024", "fall2025", "spring2026", "fall2026"].map((name) => [name, rows.filter((row) => row.sourceName === name).length]))).toEqual({ spring2023: 52, fall2023: 50, spring2024: 52, fall2025: 58, spring2026: 66, fall2026: 58 });
    expect(rows[0]).toMatchObject({ id: "5927ae205848197a3b45b11e", classNumber: "4290", instructorName: "Alyssa Byrnes", roomRaw: "Hamilton Hall - Rm 0100", roomName: null, sourceRow: 2, sourceHash: "752a292bd2555a891f9f1e319669df92a600ed0a9dc0790e5e40ee7e719d0412" });
    expect(rows.find((row) => row.id === "082071202cc5ba258909d9e5")).toMatchObject({ notes: "TTh 2-3:15 would also be possible; FB 007 needed due to equipment", roomName: "FB007", evidenceKind: "historical_planning_draft" });
  });
  it("keeps explicit combined honors aliases and literal class numbers without guessing missing identities", () => {
    const source = structuredClone(bundle.records[0]);
    source.courseCode = "COMP283/283H"; source.courseCodeRaw = "COMP283/283H"; source.classNumber = "00123";
    const [row] = parseHistoricalEvidenceBundle({ records: [source] });
    expect(row).toMatchObject({ courseCode: null, courseCodeRaw: "COMP283/283H", courseAliases: ["COMP 283", "COMP 283H"], classNumber: "00123" });
    expect(row.rawEvidence).toEqual(source);
  });
  it("preserves a valid retrieval timestamp whose timezone crosses the UTC date boundary", () => {
    const source = structuredClone(bundle.records[0]);
    source.source.retrievedAt = "2026-11-26T23:30:00-05:00";
    expect(parseHistoricalEvidenceBundle({ records: [source] })[0].retrievedAt).toBe("2026-11-26T23:30:00-05:00");
  });
  it("rejects forged confirmation, malformed provenance, duplicates, and unsupported fields", () => {
    for (const change of [{ verified: true }, { reviewStatus: "CONFIRMED" }, { preferenceSatisfied: false }, { source: { ...bundle.records[0].source, sha256: "bad" } }, { source: { ...bundle.records[0].source, url: "javascript:alert(1)" } }, { source: { ...bundle.records[0].source, row: 0 } }, { source: { ...bundle.records[0].source, retrievedAt: "2026-02-30T12:00:00Z" } }, { roomId: "forged" }]) {
      expect(() => parseHistoricalEvidenceBundle({ records: [{ ...bundle.records[0], ...change }] })).toThrow();
    }
    expect(() => parseHistoricalEvidenceBundle({ records: [bundle.records[0], bundle.records[0]] })).toThrow();
  });
});


describe("actual source alias and instructor boundaries", () => {
  it("derives only explicit note aliases for the actual cross-list and joint source rows", () => {
    const rows = parseHistoricalEvidenceBundle(bundle);
    const cross = rows.find((row) => row.id === "96559c3822af01b3e0407ed7")!;
    expect(cross).toMatchObject({ courseCode: "COMP 590", courseAliases: ["COMP 590", "COMP 790"], section: "132", classNumber: "12217", reviewStatus: "PENDING" });
    expect(cross.rawEvidence).toEqual(bundle.records.find((row) => row.recordId === cross.id));
    const declared = rows.filter((row) => /cross-listed as COMP|joint 590\/790/u.test(row.notes ?? ""));
    expect(declared).toHaveLength(21);
    expect(declared.filter((row) => row.evidenceKind === "published_course_schedule")).toHaveLength(10);
    expect(declared.filter((row) => row.evidenceKind === "historical_planning_draft")).toHaveLength(11);
    expect(declared.every((row) => row.courseAliases.length === 2)).toBe(true);
    expect(rows).toHaveLength(336);
    expect(rows.filter((row) => row.reviewStatus === "PENDING")).toHaveLength(336);
    const draft = rows.find((row) => row.id === "b1b81d2d1371996e0cb5a39d")!;
    expect(draft).toMatchObject({ courseAliases: ["COMP 590", "COMP 790"], evidenceKind: "historical_planning_draft", classNumber: null });
  });
  it("does not infer aliases from enrollment instructions, speculative notes or unrelated joint lists", () => {
    const source = structuredClone(bundle.records[0]);
    for (const note of ["COMP 790 recommended prerequisite", "ugrad enroll in 590-132", "possibly cross-listed as COMP 790-132", "not cross-listed as COMP 790-132", "joint 590/790; 60 seats total"]) {
      source.planningNoteRaw = note;
      expect(parseHistoricalEvidenceBundle({ records: [source] })[0].courseAliases).toEqual(["COMP 110"]);
    }
  });
  it("recognizes one explicit instructor and rejects actual placeholder or co-teacher rows", () => {
    for (const name of ["SINGH, MONTEK", "Montek Singh", "Ketan Mayer-Patel", "O’Connor, Siobhán", "Jack S Snoeyink"]) expect(historical.isSingleHistoricalInstructorName?.(name)).toBe(true);
    for (const name of [null, undefined, "", "To Be Announced", "ＴＢＡ", "T.B.A.", "Staff", "Teaching Team", "Henry Fuchs and Richard Marks", "Henry Fuchs / Richard Marks", "Henry Fuchs + Richard Marks", "M. Singh", "M Singh", "To Be Announced (TBA)", "Staff, TBA", "T.B.A. Instructor", "TBD Faculty"]) expect(historical.isSingleHistoricalInstructorName?.(name)).toBe(false);
    for (const id of ["6ffad59b28f69963d07a2842", "796c60a8cc6b261159b1bcd2", "1dc8d3d3bb2d8c881f6e2166"]) {
      const raw = bundle.records.find((row) => row.recordId === id)!;
      expect(historical.isSingleHistoricalInstructorName?.(raw.instructorNameRaw)).toBe(false);
      expect(parseHistoricalEvidenceBundle({ records: [raw] })[0].instructorName).toBe(raw.instructorNameRaw);
    }
  });
});
