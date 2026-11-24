import { describe, expect, it } from "vitest";
import { isCourseMirror, parseCourseTitle } from "./course-match";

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

  it("ignores events that aren't course sections", () => {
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

  it("checks all exported occurrences when reconciling mirrors", () => {
    const c = { ...course, days: [...course.days], meetingDates: ["2026-08-18", "2026-08-27"] };
    expect(isCourseMirror({ ...booking, days: [...booking.days], meetingDates: ["2026-08-18", "2026-08-27"] }, [c])).toBe(true);
    expect(isCourseMirror({ ...booking, days: [...booking.days], meetingDates: ["2026-08-18", "2026-08-20", "2026-08-27"] }, [c])).toBe(false);
  });
});
