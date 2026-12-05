import { describe, expect, it } from "vitest";
import { historyFactIdentity, isHistorySpecialCourse, normalizeHistoryCourseCode, normalizeHistoryTopic } from "./course-history-identity";

describe("literal historical course identity", () => {
  it("normalizes Unicode and spacing while preserving honors and literal identifiers", () => {
    expect(normalizeHistoryCourseCode(" ｃｏｍｐ ５４１ ")).toBe("COMP 541");
    expect(normalizeHistoryCourseCode("comp89h")).toBe("COMP 89H");
    for (const value of ["COMP 541 / COMP 790", "COMP541.001", "541", null, undefined]) expect(normalizeHistoryCourseCode(value)).toBeNull();
  });

  it("normalizes only the literal leading Special Topics prefix", () => {
    expect(normalizeHistoryTopic(" Special Topics:  Natural  Language Processing ")).toBe("natural language processing");
    expect(normalizeHistoryTopic("Special Topics： Computer Vision")).toBe("computer vision");
    expect(normalizeHistoryTopic("Advanced Special Topics: Vision")).toBe("advanced special topics: vision");
    expect(normalizeHistoryTopic(null)).toBe("");
  });

  it("requires exact topics for the supported special and honors course codes", () => {
    for (const code of ["COMP79", "COMP79H", "COMP 89", "COMP 89H", "COMP590", "COMP590H", "COMP790", "COMP790H"]) expect(isHistorySpecialCourse(code)).toBe(true);
    for (const code of ["COMP 541", "COMP 590L", "MATH 790"]) expect(isHistorySpecialCourse(code)).toBe(false);
  });

  it("scopes a literal section Class Number to its term before corrected course metadata", () => {
    const first = { term: "2025FA", classNumber: "00123", courseCode: "COMP79", courseTopic: "Vision" };
    expect(historyFactIdentity(first)).toBe(historyFactIdentity({ ...first, courseTopic: "NLP" }));
    expect(historyFactIdentity(first)).not.toBe(historyFactIdentity({ ...first, term: "2026FA" }));
    expect(historyFactIdentity(first)).not.toBe(historyFactIdentity({ ...first, classNumber: "123" }));
  });

  it("never collapses explicit different topics behind a generic label or legacy identity key", () => {
    const first = { term: "2025FA", courseLabel: "COMP 79", courseTopic: "Natural Language Processing" };
    expect(historyFactIdentity(first)).not.toBe(historyFactIdentity({ ...first, courseTopic: "Computer Vision" }));
    expect(historyFactIdentity({ ...first, identityKey: "course:comp79" })).not.toBe(historyFactIdentity({ ...first, identityKey: "course:comp79", courseTopic: "Computer Vision" }));
    expect(historyFactIdentity({ ...first, courseCode: "COMP79" })).toBe(historyFactIdentity({ ...first, courseCode: "COMP 79", courseTopic: "Special Topics: Natural Language Processing" }));
  });

  it("consolidates identical normalized legacy labels when richer identity is missing", () => {
    expect(historyFactIdentity({ term: "2025FA", courseLabel: " legacy   systems " })).toBe(historyFactIdentity({ term: "2025FA", courseLabel: "Legacy Systems" }));
  });
});
