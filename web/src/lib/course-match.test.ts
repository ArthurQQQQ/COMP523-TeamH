import { describe, expect, it } from "vitest";
import { findCalendarMismatches, isCourseMirror, parseCourseTitle } from "./course-match";

describe("parseCourseTitle", () => {
  it("reads the department's course event titles", () => {
    expect(parseCourseTitle("COMP 523.001 - FB009 (Instructor A)")).toEqual({ code: "COMP 523", section: "001", room: "FB009" });
    expect(parseCourseTitle("COMP 537 - SN011 (Instructor B)")).toEqual({ code: "COMP 537", section: null, room: "SN011" });
    expect(parseCourseTitle("COMP 690.175 - FB007(Instructor D)")).toEqual({ code: "COMP 690", section: "175", room: "FB007" });
    expect(parseCourseTitle("COMP 89 - SN115 (Instructor E)")).toEqual({ code: "COMP 89", section: null, room: "SN115" });
    expect(parseCourseTitle("COMP 590.080 SN011 (Instructor F)")).toEqual({ code: "COMP 590", section: "080", room: "SN011" });
    expect(parseCourseTitle("COMP 631")).toEqual({ code: "COMP 631", section: null, room: null });
    expect(parseCourseTitle("COMP 631-001 (Instructor G)")).toEqual({ code: "COMP 631", section: "001", room: null });
  });

  it("reads 25Live-style names and titles without a space", () => {
    expect(parseCourseTitle("COMP301")).toEqual({ code: "COMP 301", section: null, room: null });
    expect(parseCourseTitle("COMP 301 001")).toEqual({ code: "COMP 301", section: "001", room: null });
    expect(parseCourseTitle("COMP 301 001 0243")).toEqual({ code: "COMP 301", section: "001", room: null });
    expect(parseCourseTitle("COMP 301 001 7695 2269")).toEqual({ code: "COMP 301", section: "001", room: null });
    expect(parseCourseTitle("comp 301-001 SN011")).toEqual({ code: "COMP 301", section: "001", room: "SN011" });
  });

  it("ignores events that aren't course sections", () => {
    expect(parseCourseTitle("COMP 301 Office Hours")).toBeNull();
    expect(parseCourseTitle("COMP110 Weekly GTA/Instructor Meeting")).toBeNull();
    expect(parseCourseTitle("Faculty Meeting")).toBeNull();
    expect(parseCourseTitle("COMP 283 Review session")).toBeNull();
    expect(parseCourseTitle("COMP 301 - Tutorial A04")).toBeNull();
  });
});

describe("isCourseMirror", () => {
  const course = { code: "COMP 562", section: "001", roomName: "FB009", days: ["TUE", "THU"] as const, startMinute: 840, endMinute: 915 };
  const booking = { title: "COMP 562 - FB009 (Instructor C)", roomName: "FB009", days: ["TUE"] as const, startMinute: 840, endMinute: 915 };

  it("matches the calendar copy of a course", () => {
    expect(isCourseMirror({ ...booking, days: [...booking.days] }, [{ ...course, days: [...course.days] }])).toBe(true);
  });

  it("does not match a different room, time or section", () => {
    const c = { ...course, days: [...course.days] };
    expect(isCourseMirror({ ...booking, days: ["TUE"], roomName: "SN011" }, [c])).toBe(false);
    expect(isCourseMirror({ ...booking, days: ["TUE"], startMinute: 845 }, [c])).toBe(false);
    expect(isCourseMirror({ ...booking, days: ["TUE"], title: "COMP 562.002 - FB009" }, [c])).toBe(false);
    expect(isCourseMirror({ ...booking, days: ["TUE"], title: "Faculty Meeting" }, [c])).toBe(false);
  });
});

describe("findCalendarMismatches", () => {
  const course = { code: "COMP 301", section: "001", roomName: "SN011", days: ["WED" as const], startMinute: 900, endMinute: 960 };
  const at = (title: string, startMinute: number, endMinute: number, roomName = "SN011") => ({ title, roomName, days: ["WED" as const], startMinute, endMinute });

  it("finds the calendar's copy of a course at another time or in another room", () => {
    // Google Calendar says Wed 2–3; 25Live says Wed 3–4.
    expect(findCalendarMismatches([at("COMP301", 840, 900)], [course]).get(0)).toBe(course);
    expect(findCalendarMismatches([at("COMP 301 001 0243", 870, 930)], [course]).get(0)).toBe(course);
    // Same time, another room.
    expect(findCalendarMismatches([at("COMP 301.001 - SN014", 900, 960, "SN014")], [course]).get(0)).toBe(course);
  });

  it("leaves exact copies, other sections, other courses and unrelated events alone", () => {
    expect(findCalendarMismatches([at("COMP 301", 900, 960)], [course]).size).toBe(0);
    expect(findCalendarMismatches([at("COMP 301.002", 840, 900)], [course]).size).toBe(0);
    expect(findCalendarMismatches([at("COMP 311", 840, 900)], [course]).size).toBe(0);
    expect(findCalendarMismatches([at("COMP 301 Office Hours", 840, 900)], [course]).size).toBe(0);
    expect(findCalendarMismatches([{ ...at("COMP 301", 840, 900), days: ["FRI" as const] }], [course]).size).toBe(0);
    // Another room and another time: not enough to call it the same class.
    expect(findCalendarMismatches([at("COMP 301", 840, 900, "SN014")], [course]).size).toBe(0);
  });

  it("skips a course whose exact copy is also there (then the other event is something else)", () => {
    expect(findCalendarMismatches([at("COMP 301", 900, 960), at("COMP 301", 1020, 1080)], [course]).size).toBe(0);
  });
});
