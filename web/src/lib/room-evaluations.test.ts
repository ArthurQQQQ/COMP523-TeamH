import { describe, expect, it } from "vitest";
import { exportRoomEvaluationCsv, summarizeRoomEvaluations, type RoomEvaluationHistory, type RoomEvaluationRecord } from "./room-evaluations";

const rooms = [{ id: "room-a", name: "SN011" }, { id: "room-b", name: "FB009" }];
const observation = (data: Partial<RoomEvaluationRecord> = {}): RoomEvaluationRecord => ({
  id: "first", roomId: "room-a", roomName: "SN011", instructorId: null, instructorName: null, term: "2026FA", observedOn: "2026-11-01", overall: 2,
  equipment: null, acoustics: 3, layout: null, accessibility: null, comment: null, source: "Dated site visit", confirmed: true, recordedBy: "admin@unc.edu", createdAt: "2026-11-02T12:00:00Z", supersedesId: null, isCurrent: true, ...data,
});

describe("room evaluation observations", () => {
  it("keeps unknown scores null and does not invent a rating for an unobserved room", () => {
    const summaries = summarizeRoomEvaluations(rooms, [observation()]);
    expect(summaries[0]).toMatchObject({ observations: 1, confirmed: 1, averages: { overall: 2, equipment: null, acoustics: 3, layout: null, accessibility: null } });
    expect(summaries[1]).toMatchObject({ observations: 0, confirmed: 0, averages: { overall: null }, latestObservedOn: null });
  });
  it("counts only the latest correction and excludes unconfirmed observations from averages", () => {
    const summaries = summarizeRoomEvaluations(rooms, [
      observation(), observation({ id: "second", supersedesId: "first", overall: 4, observedOn: "2026-11-03" }),
      observation({ id: "third", supersedesId: "second", overall: 5, observedOn: "2026-11-04" }),
      observation({ id: "pending", overall: 1, confirmed: false }),
    ]);
    expect(summaries[0]).toMatchObject({ observations: 2, confirmed: 1, unconfirmed: 1, corrections: 2, averages: { overall: 5 }, latestObservedOn: "2026-11-04" });
  });
  it("does not treat missing dimension scores as zero in a mean", () => {
    const summaries = summarizeRoomEvaluations(rooms, [observation(), observation({ id: "other", overall: 3, equipment: 4, acoustics: null })]);
    expect(summaries[0].averages).toMatchObject({ overall: 2.5, equipment: 4, acoustics: 3 });
  });
  it("does not resurrect an observation when its correction is outside the faculty-visible scope", () => {
    const summaries = summarizeRoomEvaluations(rooms, [observation({ isCurrent: false })]);
    expect(summaries[0]).toMatchObject({ observations: 0, confirmed: 0, averages: { overall: null } });
  });
  it("exports original and corrected records with provenance and CSV formula escaping", () => {
    const evaluations = [observation({ comment: "=HYPERLINK(\"https://invalid.example\")" }), observation({ id: "fixed", supersedesId: "first", source: "@unsafe source", overall: 4 })];
    const history: RoomEvaluationHistory = { generatedAt: "2026-11-05T12:00:00Z", scope: "workspace", rooms, instructors: [], evaluations, summaries: summarizeRoomEvaluations(rooms, evaluations), note: "Observed only" };
    const csv = exportRoomEvaluationCsv(history);
    expect(csv).toContain("supersedes_id,is_current,scope,exported_at");
    expect(csv).toContain('"\'=HYPERLINK(""https://invalid.example"")"');
    expect(csv).toContain("'@unsafe source");
    expect(csv).toContain("admin@unc.edu");
    expect(csv).toContain("2026-11-02T12:00:00Z,,false,workspace,2026-11-05T12:00:00Z");
    expect(csv).toContain("first,true,workspace,2026-11-05T12:00:00Z");
    expect(history.evaluations).toHaveLength(2);
  });
});
