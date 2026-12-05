import { beforeEach, describe, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({ evidence: vi.fn(), preview: vi.fn() }));
vi.mock("./historical-evidence", () => ({ getHistoricalEvidence: deps.evidence }));
vi.mock("./semester-planning", () => ({ previewSemesterPlan: deps.preview }));
import { previewHistoricalCourse as runPreview } from "./historical-preview";
const previewHistoricalCourse = (input: unknown) => runPreview(input, new Date("2026-11-26T18:00:00Z"));

const source = () => ({ id: "history-source", term: "2026SP", courseCode: "COMP 541", courseAliases: ["COMP 541"], section: "1", classNumber: "3362", title: "Digital Logic & Computer Design", instructorName: "Singh,Montek", roomName: "FB007", evidenceKind: "published_course_schedule", reviewStatus: "PENDING", sourceUrl: "https://cs.unc.edu/graduate/course-offerings/", sourceHash: "a".repeat(64), sourceRow: 36 });
const input = () => ({ recordId: "history-source", targetTerm: "2027SP", enrollment: 20, days: ["MON", "WED", "FRI"], startMinute: 805, endMinute: 855, startDate: "2027-01-11", endDate: "2027-01-15", usePendingHistory: true });
beforeEach(() => { vi.clearAllMocks(); deps.evidence.mockResolvedValue(source()); deps.preview.mockResolvedValue({ plan: { status: "DRAFT", requiresLiveRecheck: true, assignments: [], unassigned: [], warnings: [] } }); });

describe("source-backed historical course draft", () => {
  it("creates a fresh fixed-time request from the selected evidence without reusing its Class Number or releasing occupancy", async () => {
    await previewHistoricalCourse(input());
    expect(deps.evidence).toHaveBeenCalledWith("history-source");
    expect(deps.preview).toHaveBeenCalledWith([expect.objectContaining({ id: "history-draft:history-source:2027SP", title: source().title, courseCode: "COMP 541", instructorName: "Singh,Montek", term: "2027SP", enrollment: 20, days: ["MON", "WED", "FRI"], startMinute: 805, endMinute: 855, startDate: "2027-01-11", endDate: "2027-01-15" })], "historical-evidence");
    const request = deps.preview.mock.calls[0][0][0];
    expect(request).not.toHaveProperty("classNumber");
    expect(request).not.toHaveProperty("preferredRoomIds");
    expect(deps.preview.mock.calls[0]).toHaveLength(2);
  });

  it("keeps pending advice out of the verified-only policy unless explicitly enabled", async () => {
    await previewHistoricalCourse({ ...input(), usePendingHistory: false });
    expect(deps.preview.mock.calls[0][1]).toBe("teaching-continuity");
  });

  it("requires a future term, real target dates, explicit enrollment and valid weekday/time values", async () => {
    for (const change of [{ targetTerm: "2026SP" }, { targetTerm: "2025FA" }, { targetTerm: "spring2027" }, { enrollment: 0 }, { enrollment: undefined }, { startDate: "2026-01-11" }, { endDate: "2028-01-15" }, { startDate: "2027-02-30" }, { endMinute: 800 }, { days: ["MON", "MON"] }, { days: ["BOGUS"] }, { usePendingHistory: undefined }]) {
      await expect(previewHistoricalCourse({ ...input(), ...change })).rejects.toMatchObject({ status: 400 });
    }
    expect(deps.preview).not.toHaveBeenCalled();
  });

  it("rejects forged preferences, actor values, current course IDs and unsupported request fields", async () => {
    for (const extra of [{ classNumber: "3362" }, { preferredRoomIds: ["room-id"] }, { instructorId: "teacher" }, { actor: "admin@unc.edu" }, { storedMeetingIds: ["current-meeting"] }, { apply: true }]) {
      await expect(previewHistoricalCourse({ ...input(), ...extra })).rejects.toMatchObject({ status: 400 });
    }
    expect(deps.preview).not.toHaveBeenCalled();
  });

  it("does not allocate from rejected evidence or a tentative planning artifact", async () => {
    for (const change of [{ reviewStatus: "REJECTED" }, { evidenceKind: "historical_planning_draft" }]) {
      deps.evidence.mockResolvedValue({ ...source(), ...change });
      await expect(previewHistoricalCourse(input())).rejects.toMatchObject({ status: 400 });
    }
    expect(deps.preview).not.toHaveBeenCalled();
  });

  it("keeps special topics bound to their original title and rejects unsupported course-code substitutions", async () => {
    deps.evidence.mockResolvedValue({ ...source(), courseCode: "COMP 790", courseAliases: ["COMP 790"], title: "Special Topics: Transfer Learning" });
    await previewHistoricalCourse(input());
    expect(deps.preview.mock.calls[0][0][0]).toMatchObject({ courseCode: "COMP 790", courseTopic: "Special Topics: Transfer Learning" });
    await expect(previewHistoricalCourse({ ...input(), courseCode: "COMP 541" })).rejects.toMatchObject({ status: 400 });
  });

  it("requires an explicit choice for a combined historical course alias", async () => {
    deps.evidence.mockResolvedValue({ ...source(), courseCode: null, courseAliases: ["COMP 283", "COMP 283H"] });
    await expect(previewHistoricalCourse(input())).rejects.toMatchObject({ status: 400 });
    await previewHistoricalCourse({ ...input(), courseCode: "comp283h" });
    expect(deps.preview.mock.calls[0][0][0]).toMatchObject({ courseCode: "COMP 283H" });
  });

  it("requires a recorded instructor instead of inventing a name", async () => {
    deps.evidence.mockResolvedValue({ ...source(), instructorName: null });
    await expect(previewHistoricalCourse(input())).rejects.toMatchObject({ status: 400 });
    expect(deps.preview).not.toHaveBeenCalled();
  });

  it("rejects target dates that contradict the selected term season", async () => {
    for (const change of [
      { targetTerm: "2027SP", startDate: "2027-10-11", endDate: "2027-10-15" },
      { targetTerm: "2027FA", startDate: "2027-01-11", endDate: "2027-01-15" },
      { targetTerm: "2027SU", startDate: "2027-12-01", endDate: "2027-12-15" },
    ]) await expect(previewHistoricalCourse({ ...input(), ...change })).rejects.toMatchObject({ status: 400 });
    expect(deps.preview).not.toHaveBeenCalled();
  });

  it("rejects unresolved team teachers and placeholder names instead of skipping individual teacher conflicts", async () => {
    for (const instructorName of ["To Be Announced", "TBA", "STAFF", "Recorded Teacher & Another Teacher", "Recorded Teacher; Another Teacher"]) {
      deps.evidence.mockResolvedValue({ ...source(), instructorName });
      await expect(previewHistoricalCourse(input())).rejects.toMatchObject({ status: 400 });
    }
    expect(deps.preview).not.toHaveBeenCalled();
  });

  it("rejects already-past meetings even if the target term label follows the historical source", async () => {
    await expect(previewHistoricalCourse({ ...input(), targetTerm: "2026FA", startDate: "2026-11-01", endDate: "2026-11-15" })).rejects.toMatchObject({ status: 400 });
    expect(deps.preview).not.toHaveBeenCalled();
  });
});
