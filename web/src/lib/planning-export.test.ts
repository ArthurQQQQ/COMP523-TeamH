import { describe, expect, it } from "vitest";
import type { SemesterPreview } from "@/services/semester-planning";
import { planSemester } from "./semester-planner";
import { exportSemesterCsv, exportSemesterJson } from "./planning-export";

const requests = [
  { id: "REQ-1", title: '=HYPERLINK("https://example.invalid")', enrollment: 20, days: ["MON" as const], startMinute: 540, endMinute: 600, startDate: "2027-01-11", endDate: "2027-04-30" },
  { id: "REQ-2", title: "Topics, theory\nand practice", enrollment: 999, days: ["TUE" as const], startMinute: 600, endMinute: 660, startDate: "2027-01-11", endDate: "2027-04-30", preferredBuilding: "PREFERRED-BUILDING", excludedDates: ["2027-03-16", "2027-03-23"] },
];
const preview: SemesterPreview = {
  plan: planSemester({ requests, rooms: [{ id: "room-1", name: "FB009", capacity: 80 }], busyByRoom: {} }),
  generatedAt: "2026-11-09T12:00:00.000Z",
  sources: { googleCalendarMode: "mock", twentyFiveLiveMode: "file", lastGoogleSync: null, lastTwentyFiveLiveSync: null },
  coverage: requests.map((r) => ({ requestId: r.id, roomId: "room-1", roomName: "FB009", from: r.startDate, to: r.endDate, status: "unknown", reason: "Reporting window not verified" })),
};

describe("planning review exports", () => {
  it("exports the department upload timestamp separately from the 25Live sync", () => {
    const snapshot = { ...preview, sources: { ...preview.sources, lastDepartmentTableImport: "2026-12-02T18:00:00.000Z" } };
    const csv = exportSemesterCsv(snapshot);
    expect(csv).toContain("last_department_table_import");
    expect(csv).toContain("2026-12-02T18:00:00.000Z");
    expect(JSON.parse(exportSemesterJson(snapshot)).sources).toMatchObject({ lastDepartmentTableImport: "2026-12-02T18:00:00.000Z", lastTwentyFiveLiveSync: null });
  });
  it("includes assigned and unassigned request IDs with provenance and explanations", () => {
    const csv = exportSemesterCsv(preview);
    expect(csv).toContain("REQ-1");
    expect(csv).toContain("REQ-2");
    expect(csv).toContain("FB009");
    expect(csv).toContain("UNASSIGNED");
    expect(csv).toContain("unknown");
    expect(csv).toContain("2026-11-09T12:00:00.000Z");
    expect(csv).toContain("file");
    expect(csv).toContain("999 students");
    expect(csv).toContain("preferred_building");
    expect(csv).toContain("PREFERRED-BUILDING");
    expect(csv).toContain("excluded_dates");
    expect(csv).toContain("2027-03-16|2027-03-23");
    expect(csv).toContain('"Topics, theory\nand practice"');
  });

  it("neutralizes formula-like spreadsheet cells without changing the JSON source", () => {
    const csv = exportSemesterCsv(preview);
    expect(csv).toContain('"\'=HYPERLINK(""https://example.invalid"")"');
    const json = JSON.parse(exportSemesterJson(preview));
    expect(json.plan.assignments[0].request.title).toBe('=HYPERLINK("https://example.invalid")');
    expect(json.plan.unassigned[0].request.id).toBe("REQ-2");
    expect(json.plan.unassigned[0].request.excludedDates).toEqual(["2027-03-16", "2027-03-23"]);
    expect(json.coverage).toEqual(preview.coverage);
    expect(json.sources.twentyFiveLiveMode).toBe("file");
  });

  it("exports empty batches as a header and preserves empty results in JSON", () => {
    const empty = { ...preview, plan: { ...preview.plan, assignments: [], unassigned: [], summary: { requested: 0, proposed: 0, unassigned: 0 } }, coverage: [] };
    expect(exportSemesterCsv(empty).split("\r\n")).toHaveLength(2);
    expect(JSON.parse(exportSemesterJson(empty)).plan.summary.requested).toBe(0);
  });
});
