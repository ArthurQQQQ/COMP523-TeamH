import { describe, expect, it } from "vitest";
import { prepareAnnualCsv } from "./annual-csv";
import { DEPARTMENT_CSV_COLUMNS } from "./department-csv";

const headers = [...DEPARTMENT_CSV_COLUMNS, "Instructor"];
const row = (changes: Record<string, string> = {}) => headers.map((column) => ({ Term: "2026FA", "Class Number": "00123", "Course Code": "COMP 790", Section: "901", Title: "Fictional robotics topic", Date: "2026-11-02", Start: "09:00", End: "09:50", Room: "FB009", Enrollment: "20", Instructor: "Fictional Teacher", ...changes }[column] ?? ""));
const csv = (rows = [row()], columns: readonly string[] = headers) => [columns, ...rows].map((line) => line.map((cell) => /[",\r\n]/u.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell).join(",")).join("\r\n");
const prepare = (source = csv()) => prepareAnnualCsv({ year: 2026, filename: "department.csv", csv: source });

describe("normalized department course occurrence CSV", () => {
  it("autodetects identity headers, preserves zeros and exact dates, and retains original duplicate row numbers", () => {
    const value = prepare(csv([row(), row({ Date: "2026-11-04", Enrollment: "25" }), row(), row({ Room: "AR0121" })]));
    expect(value.summary).toMatchObject({ sourceKind: "department_table", courses: 1, rows: 4, rooms: 1, omittedRows: 1, terms: ["2026FA"] });
    expect(value.data.reservations).toHaveLength(1);
    const meeting = value.data.reservations[0];
    expect(meeting).toMatchObject({ class_number: "00123", section: "901", title: "Fictional robotics topic", instructor: "Fictional Teacher", expected_head_count: 25, meeting_dates: ["2026-11-02", "2026-11-04"] });
    expect(value.sourceRows?.[meeting.reservation_id]).toEqual([2, 3, 4]);
    expect(value.summary.notes.join(" ")).toMatch(/not a live 25Live|not establish.*availability/u);
  });
  it("accepts canonical camelCase headers and case-insensitive room prefixes without a setup selector", () => {
    const value = prepare(csv([row({ Room: "sn-fb009" })], headers.map((value) => value.replaceAll(" ", "").toLowerCase())));
    expect(value.data.spaces[0].space_name).toBe("FB009");
    expect(value.summary.sourceKind).toBe("department_table");
  });
  it("keeps separate special topics and terms as separate identities instead of merging by course number", () => {
    const value = prepare(csv([row(), row({ "Class Number": "00124", Section: "902", Title: "Fictional vision topic" }), row({ Term: "2026SP", Date: "2026-03-02", Title: "Fictional old topic" })]));
    expect(value.summary.courses).toBe(3);
    expect(value.data.reservations.map((value) => [value.term_code, value.class_number, value.title])).toEqual([
      ["2026FA", "00123", "Fictional robotics topic"], ["2026FA", "00124", "Fictional vision topic"], ["2026SP", "00123", "Fictional old topic"],
    ]);
  });
  it("rejects contradictory class and section identities before any persistence", () => {
    const variations: Record<string, string>[] = [{ Title: "A different topic" }, { "Course Code": "COMP 590" }, { Instructor: "A Different Teacher" }, { "Class Number": "00124" }];
    for (const change of variations) {
      expect(() => prepare(csv([row(), row(change)]))).toThrow(/row 3.*conflict|row 3.*different Class Numbers/iu);
    }
  });
  it("validates dates, source year, times and headcounts even for omitted rooms", () => {
    const variations: Record<string, string>[] = [{ Term: "2027FA" }, { Date: "2026-02-30" }, { Date: "11/2/2026" }, { Start: "9:00" }, { Start: "24:00" }, { End: "09:00" }, { Enrollment: "-1" }, { Enrollment: "2.5" }, { "Class Number": "123.0" }];
    for (const change of variations) {
      expect(() => prepare(csv([row(), row({ ...change, Room: "AR0121" })]))).toThrow(/row 3/iu);
    }
  });
  it("rejects ambiguous normalized headers, missing identities and tables wholly outside the room inventory", () => {
    expect(() => prepare(csv([row()], [...headers.slice(0, -1), "classNumber"]))).toThrow(/duplicate normalized headers/u);
    expect(() => prepare(csv([row()], headers.map((column) => column === "Class Number" ? "ID" : column)))).toThrow(/missing required columns.*Class Number/u);
    expect(() => prepare(csv([row({ Room: "AR0121" })]))).toThrow(/configured rooms/u);
  });
  it("preserves Unicode and quoted multiline titles without inferring teacher preferences", () => {
    const value = prepare(csv([row({ Title: 'Fictional "topic", 中文\npart', Instructor: "" })]));
    expect(value.data.reservations[0]).toMatchObject({ title: 'Fictional "topic", 中文\npart', instructor: undefined });
    expect(value.data.events).toEqual([]);
  });
});
