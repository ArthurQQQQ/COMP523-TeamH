import { describe, expect, it } from "vitest";
import {
  buildPlanRows,
  changeRequestText,
  compareTerms,
  effectiveStatus,
  formatMeetingPattern,
  parseMeetingPattern,
  parsePlanSheet,
  parseTerm,
  planDifferences,
  readLive,
  readSheetRoom,
  readSheetStatus,
  termLabel,
  type PlanSlot,
} from "./plan";

const live: PlanSlot = { roomName: "SN011", days: ["TUE", "THU"], startMinute: 9 * 60 + 30, endMinute: 10 * 60 + 45, startDate: "2026-08-18", endDate: "2026-12-03" };

describe("planDifferences", () => {
  it("is empty when the plan matches 25Live, even if the dates differ", () => {
    expect(planDifferences({ ...live, startDate: "2026-08-17", endDate: "2026-12-04" }, live)).toEqual([]);
  });

  it("lists room, day and time changes", () => {
    const planned = { ...live, roomName: "FB009", days: ["MON", "WED"] as PlanSlot["days"], startMinute: 13 * 60 + 25, endMinute: 14 * 60 + 40 };
    expect(planDifferences(planned, live)).toEqual([
      { field: "room", live: "SN011", planned: "FB009" },
      { field: "days", live: "Tue/Thu", planned: "Mon/Wed" },
      { field: "time", live: "9:30 AM–10:45 AM", planned: "1:25 PM–2:40 PM" },
    ]);
  });

  it("treats a missing room as the Registrar assigning one, and has nothing to compare without 25Live", () => {
    expect(planDifferences({ ...live, roomName: null }, live)).toEqual([{ field: "room", live: "SN011", planned: "Registrar assigns" }]);
    expect(planDifferences(live, null)).toEqual([]);
  });
});

describe("effectiveStatus", () => {
  it("is In 25Live exactly when 25Live has the plan", () => {
    expect(effectiveStatus("DRAFT", true, [])).toBe("IN_25LIVE");
    expect(effectiveStatus("CHANGE_REQUESTED", true, [])).toBe("IN_25LIVE");
  });

  it("drops a changed In 25Live row back to Draft, and keeps what the person picked otherwise", () => {
    const diff = [{ field: "room" as const, live: "SN011", planned: "FB009" }];
    expect(effectiveStatus("IN_25LIVE", true, diff)).toBe("DRAFT");
    expect(effectiveStatus("CONFIRMED", true, diff)).toBe("CONFIRMED");
    expect(effectiveStatus("IN_25LIVE", false, [])).toBe("DRAFT");
    expect(effectiveStatus("CHANGE_REQUESTED", false, [])).toBe("CHANGE_REQUESTED");
  });
});

describe("terms", () => {
  it("reads codes and names", () => {
    expect(parseTerm("2027SP")).toBe("2027SP");
    expect(parseTerm("spring 2027")).toBe("2027SP");
    expect(parseTerm("Fall 2026")).toBe("2026FA");
    expect(parseTerm("Summer II 2027")).toBe("2027S2");
    expect(parseTerm("next term")).toBeNull();
  });

  it("labels and orders terms", () => {
    expect(termLabel("2027SP")).toBe("Spring 2027");
    expect(termLabel("weird")).toBe("weird");
    expect(["2027FA", "2026FA", "2027SP", "2027S1"].sort(compareTerms)).toEqual(["2026FA", "2027SP", "2027S1", "2027FA"]);
  });
});

describe("readLive", () => {
  it("reads the stored 25Live version and rejects junk", () => {
    expect(readLive(live)).toEqual(live);
    expect(readLive(null)).toBeNull();
    expect(readLive({ roomName: "SN011" })).toBeNull();
  });
});

describe("changeRequestText", () => {
  it("says what 25Live has, what we want, and the note", () => {
    const text = changeRequestText(
      [
        { term: "2026FA", code: "COMP 550", section: "001", title: "Algorithms", instructor: "Instructor A", enrollment: 50, planned: { ...live, roomName: "FB009" }, live, note: "SN011 double-booked" },
        { term: "2026FA", code: "COMP 590", section: "140", title: "Special Topics", instructor: null, enrollment: 20, planned: { ...live, roomName: null }, live: null, note: null },
      ],
      "staff@example.edu",
      new Date("2026-11-30T12:00:00Z"),
    );
    expect(text).toContain("UNC Computer Science (Fall 2026)");
    expect(text).toContain("Requested by: staff@example.edu");
    expect(text).toContain("1. COMP 550-001 Algorithms (Instructor A), cap 50");
    expect(text).toContain("Currently in 25Live: Tue/Thu 9:30 AM–10:45 AM, SN011");
    expect(text).toContain("Requested: Tue/Thu 9:30 AM–10:45 AM, FB009");
    expect(text).toContain("Change: room SN011 -> FB009");
    expect(text).toContain("Note: SN011 double-booked");
    expect(text).toContain("2. COMP 590-140 Special Topics, cap 20");
    expect(text).toContain("New meeting, not in 25Live yet.");
    expect(text).toContain("Requested: Tue/Thu 9:30 AM–10:45 AM, room to be assigned by the Registrar,");
  });
});

describe("buildPlanRows", () => {
  it("writes the planning sheet's columns first, one row per meeting in term and course order", () => {
    const base = { title: "T", instructor: null, enrollment: 10, capacity: 60, status: "DRAFT" as const, differences: [], inLive: false, problems: [], note: null, updatedAt: new Date("2026-11-30T00:00:00Z") };
    const rows = buildPlanRows([
      { ...base, term: "2027SP", code: "COMP 110", section: "001", planned: { ...live, roomName: null }, instructor: "Instructor B", enrollment: 296, note: "Create this new class" },
      { ...base, term: "2026FA", code: "COMP 550", section: "001", planned: live, inLive: true, status: "IN_25LIVE" as const },
    ]);
    expect(rows[0].slice(0, 8)).toEqual(["Course Num", "Sec", "Meeting pattern", "Instructor", "Room", "Cap", "TODO", "Status"]);
    expect(rows[1].slice(0, 9)).toEqual(["550", "1", "TuTh 9:30AM - 10:45AM", "", "Sitterson SN011", "10", "", "In 25Live", "Fall 2026"]);
    expect(rows[2].slice(0, 9)).toEqual(["110", "1", "TuTh 9:30AM - 10:45AM", "Instructor B", "", "296", "Create this new class", "Draft", "Spring 2027"]);
    expect(rows[2][11]).toBe("Not in 25Live yet");
  });
});

describe("meeting patterns", () => {
  it("reads and writes ConnectCarolina's patterns", () => {
    expect(parseMeetingPattern("MoWeFr 9:05AM - 9:55AM")).toEqual({ days: ["MON", "WED", "FRI"], startMinute: 545, endMinute: 595 });
    expect(parseMeetingPattern("TuTh 12:30PM - 1:45PM")).toEqual({ days: ["TUE", "THU"], startMinute: 750, endMinute: 825 });
    expect(parseMeetingPattern("tuth 3:30 pm–4:45 pm")).toEqual({ days: ["TUE", "THU"], startMinute: 930, endMinute: 1005 });
    expect(parseMeetingPattern("TBA")).toBeNull();
    expect(parseMeetingPattern("MoWe 4:00PM - 3:00PM")).toBeNull();
    expect(formatMeetingPattern(["MON", "WED", "FRI"], 545, 595)).toBe("MoWeFr 9:05AM - 9:55AM");
    expect(formatMeetingPattern(["TUE", "THU"], 720, 795)).toBe("TuTh 12:00PM - 1:15PM");
  });
});

describe("the planning sheet", () => {
  it("reads rooms: ours, pre-assigned campus rooms, and blank for the Registrar", () => {
    const ours = ["SN014", "FB007"];
    expect(readSheetRoom("Sitterson SN014", ours)).toEqual({ room: "SN014", campusRoom: null });
    expect(readSheetRoom("Sitterson FB007", ours)).toEqual({ room: "FB007", campusRoom: null });
    expect(readSheetRoom("Carroll 0111", ours)).toEqual({ room: null, campusRoom: "Carroll 0111" });
    expect(readSheetRoom("  ", ours)).toEqual({ room: null, campusRoom: null });
  });

  it("maps its free-text status", () => {
    expect(readSheetStatus("formstack submitted")).toBe("CHANGE_REQUESTED");
    expect(readSheetStatus("Confirmed")).toBe("CONFIRMED");
    expect(readSheetStatus("ask about room")).toBe("DRAFT");
  });

  it("reads rows pasted from Google Sheets, finding the header row", () => {
    const pasted = [
      "Course Num\tSec\tMeeting pattern\tInstructor\tRoom\tCap\tTODO\tStatus",
      "110\t1\tMoWeFr 9:05AM - 9:55AM\tInstructor A\t\t296\t\t",
      "116\t1\tTuTh 3:30PM - 4:45PM\tInstructor B\tSitterson SN014\t125\tCreate this new class\tformstack submitted",
      "283H\t1\tMoWe 9:05AM - 10:20AM\tInstructor C\t\t24\t\t",
      "\t\t\t\t\t\t\t",
      "999\t1\tTBA\t\t\t10\t\t",
    ].join("\n");
    const { rows, errors } = parsePlanSheet(pasted);
    expect(rows.map((r) => [r.code, r.section, r.days.join(","), r.startMinute, r.room, r.cap])).toEqual([
      ["COMP 110", "001", "MON,WED,FRI", 545, "", 296],
      ["COMP 116", "001", "TUE,THU", 930, "Sitterson SN014", 125],
      ["COMP 283H", "001", "MON,WED", 545, "", 24],
    ]);
    expect(rows[1]).toMatchObject({ instructor: "Instructor B", todo: "Create this new class", status: "formstack submitted", line: 3 });
    expect(errors).toEqual(['Line 6 (COMP 999): can\'t read meeting pattern "TBA". Use e.g. "MoWeFr 9:05AM - 9:55AM".']);
  });

  it("reads a CSV download too, and says when the header is missing", () => {
    const csv = 'Course Num,Sec,Meeting pattern,Instructor,Room,Cap\n455,1,TuTh 8:00AM - 9:15AM,"Doe, Jane",Sitterson SN014,120\n';
    expect(parsePlanSheet(csv).rows[0]).toMatchObject({ code: "COMP 455", instructor: "Doe, Jane", startMinute: 480 });
    expect(parsePlanSheet("110\t1\tMoWeFr 9:05AM - 9:55AM").errors[0]).toMatch(/header row/);
  });
});
