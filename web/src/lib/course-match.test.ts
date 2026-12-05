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
  const dates = { startDate: new Date("2026-08-18"), endDate: new Date("2026-12-08") };
  const course = { code: "COMP 562", section: "001", roomName: "FB009", days: ["TUE", "THU"] as const, startMinute: 840, endMinute: 915, ...dates };
  const booking = { title: "COMP 562.001 - FB009 (Instructor C)", roomName: "FB009", days: ["TUE", "THU"] as const, startMinute: 840, endMinute: 915, ...dates };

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

  it("keeps bookings with an unspecified section or partial date pattern occupied", () => {
    const c = { ...course, days: [...course.days] };
    expect(isCourseMirror({ ...booking, days: [...booking.days], title: "COMP 562 - FB009" }, [c])).toBe(false);
    expect(isCourseMirror({ ...booking, days: ["TUE"] }, [c])).toBe(false);
    expect(isCourseMirror({ ...booking, days: [...booking.days], endDate: new Date("2026-09-01") }, [c])).toBe(false);
    expect(isCourseMirror({ ...booking, days: [...booking.days], term: "2027SP" }, [{ ...c, term: "2026FA" }])).toBe(false);
    expect(isCourseMirror({ ...booking, days: [...booking.days], classNumber: "12345" }, [{ ...c, classNumber: "54321" }])).toBe(false);
  });

  it("uses the Class Number and term encoded in a title without merging a different topic", () => {
    const c = { ...course, code: "COMP 790", classNumber: "01234", term: "2026FA", days: [...course.days] };
    const b = { ...booking, title: "COMP 790 001 01234 2269", days: [...booking.days] };
    expect(isCourseMirror(b, [c])).toBe(true);
    expect(isCourseMirror({ ...b, title: "COMP 790 001 54321 2269" }, [c])).toBe(false);
    expect(isCourseMirror({ ...b, title: "COMP 790 001 01234 2272" }, [c])).toBe(false);
    expect(isCourseMirror(b, [{ ...c, classNumber: null }])).toBe(false);
  });

  it("checks all exported occurrences when reconciling mirrors", () => {
    const c = { ...course, days: [...course.days], meetingDates: ["2026-08-18", "2026-08-27"] };
    expect(isCourseMirror({ ...booking, days: [...booking.days], meetingDates: ["2026-08-18", "2026-08-27"] }, [c])).toBe(true);
    expect(isCourseMirror({ ...booking, days: [...booking.days], meetingDates: ["2026-08-18", "2026-08-20", "2026-08-27"] }, [c])).toBe(false);
  });
});

describe("findCalendarMismatches", () => {
  const dates = { startDate: new Date("2026-08-18"), endDate: new Date("2026-12-08") };
  const course = { code: "COMP 301", section: "001", classNumber: "0243", term: "2026FA", roomName: "SN011", days: ["WED" as const], startMinute: 900, endMinute: 960, ...dates };
  const at = (title: string, startMinute: number, endMinute: number, roomName = "SN011") => ({ title, roomName, days: ["WED" as const], startMinute, endMinute, ...dates });

  it("reports an identified calendar course at another time or room", () => {
    expect(findCalendarMismatches([at("COMP301.001", 840, 900)], [course]).get(0)).toBe(course);
    expect(findCalendarMismatches([at("COMP 301 001 0243 2269", 870, 930)], [course]).get(0)).toBe(course);
    expect(findCalendarMismatches([at("COMP 301.001 - SN014", 900, 960, "SN014")], [course]).get(0)).toBe(course);
  });

  it("leaves exact copies, other sections, other courses and unrelated events alone", () => {
    expect(findCalendarMismatches([at("COMP 301.001", 900, 960)], [course]).size).toBe(0);
    expect(findCalendarMismatches([at("COMP 301.002", 840, 900)], [course]).size).toBe(0);
    expect(findCalendarMismatches([at("COMP 311.001", 840, 900)], [course]).size).toBe(0);
    expect(findCalendarMismatches([at("COMP 301 Office Hours", 840, 900)], [course]).size).toBe(0);
    expect(findCalendarMismatches([{ ...at("COMP 301.001", 840, 900), days: ["FRI" as const] }], [course]).size).toBe(0);
    expect(findCalendarMismatches([at("COMP 301.001", 840, 900, "SN014")], [course]).size).toBe(0);
  });

  it("does not infer identity from a bare course code, conflicting IDs or another term", () => {
    expect(findCalendarMismatches([at("COMP301", 840, 900)], [course]).size).toBe(0);
    expect(findCalendarMismatches([at("COMP 301 001 9999 2269", 840, 900)], [course]).size).toBe(0);
    expect(findCalendarMismatches([at("COMP 301 001 0243 2272", 840, 900)], [course]).size).toBe(0);
    expect(findCalendarMismatches([{ ...at("COMP 301.001", 840, 900), startDate: new Date("2027-08-18"), endDate: new Date("2027-12-08") }], [course]).size).toBe(0);
    expect(findCalendarMismatches([{ title: "COMP 301.001", roomName: "SN011", days: ["WED"], startMinute: 840, endMinute: 900 }], [course]).size).toBe(0);
  });

  it("skips ambiguous patterns and a course whose exact copy is also there", () => {
    expect(findCalendarMismatches([at("COMP 301.001", 840, 900)], [course, { ...course, startMinute: 930 }]).size).toBe(0);
    expect(findCalendarMismatches([at("COMP 301.001", 900, 960), at("COMP 301.001", 1020, 1080)], [course]).size).toBe(0);
  });

  it("honors exact source dates and excluded dates for stale-copy candidates", () => {
    const booking = { ...at("COMP 301.001", 840, 900), meetingDates: ["2026-08-19"] };
    expect(findCalendarMismatches([booking], [{ ...course, meetingDates: ["2026-08-26"] }]).size).toBe(0);
    expect(findCalendarMismatches([booking], [{ ...course, excludedDates: ["2026-08-19"] }]).size).toBe(0);
  });
});
