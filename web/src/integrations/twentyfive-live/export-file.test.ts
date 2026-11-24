import { describe, expect, it } from "vitest";
import { mapReservation } from "./map";
import { parseCsv, readExport } from "./export-file";

const HEADER =
  "Event Name,Day,Setup,Pre-Event,Event Start,Event End,Post-Event,Takedown,Location,Formal Name,Layout,Exp. Head Count,Reg. Head Count,Act. Head Count,Event Title,Event Type,Organization";
const row = (name: string, day: string, start: string, end: string, location: string, extra: { setup?: string; takedown?: string; exp?: string; title?: string; type?: string; org?: string } = {}) =>
  [name, day, extra.setup ?? start, start, start, end, end, extra.takedown ?? end, location, '"Some Hall, Room 1"', "", extra.exp ?? "40", "", "", extra.title ?? "TITLE", extra.type ?? "LEC", extra.org ?? "COMP"].join(",");
const ROOMS = ["FB009", "SN014"];

describe("parseCsv", () => {
  it("handles quoted commas, doubled quotes, and CRLF", () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
  });
});

describe("readExport", () => {
  it("folds a section's dates into a weekly meeting", () => {
    const csv = [
      HEADER,
      row("COMP 475 001 7301 2269", "8/18/2026", "9:30 AM", "10:45 AM", "SN-SN014", { title: "INTRO TO ROBOTICS" }),
      row("COMP 475 001 7301 2269", "8/20/2026", "9:30 AM", "10:45 AM", "SN-SN014", { title: "INTRO TO ROBOTICS" }),
      row("COMP 475 001 7301 2269", "12/3/2026", "9:30 AM", "10:45 AM", "SN-SN014", { title: "INTRO TO ROBOTICS" }),
    ].join("\n");
    const { reservations, spaces } = readExport(csv, ROOMS);
    expect(spaces).toEqual([{ space_id: 1, space_name: "SN014", max_capacity: 0 }]);
    expect(reservations).toHaveLength(1);
    expect(mapReservation(reservations[0])).toMatchObject({
      term: "2026FA",
      code: "COMP 475",
      section: "001",
      title: "Intro to Robotics",
      days: ["TUE", "THU"],
      startMinute: 9 * 60 + 30,
      endMinute: 10 * 60 + 45,
      startDate: new Date("2026-08-18T00:00:00Z"),
      endDate: new Date("2026-12-03T00:00:00Z"),
      classNumber: "7301",
      meetingDates: ["2026-08-18", "2026-08-20", "2026-12-03"],
    });
  });

  it("merges combined sections that share a room and time", () => {
    const csv = [
      HEADER,
      row("ENGL 268 001 BG 9428 2269", "8/19/2026", "2:30 PM", "3:45 PM", "SN-FB009", { exp: "60" }),
      row("ENGL 268H 001 BG 9429 2269", "8/19/2026", "2:30 PM", "3:45 PM", "SN-FB009", { exp: "10" }),
    ].join("\n");
    const { reservations, notes } = readExport(csv, ROOMS);
    expect(reservations).toHaveLength(1);
    // Each combined row carries the shared total.
    expect(reservations[0]).toMatchObject({ subject: "ENGL", catalog_number: "268", expected_head_count: 60 });
    expect(reservations[0].title).toContain("combined with ENGL 268H.001");
    expect(reservations[0].combined_sections).toEqual([{ class_number: "9429", subject: "ENGL", catalog_number: "268H", section: "001" }]);
    expect(notes.join(" ")).toContain("Combined sections");
  });

  it("distinguishes reused Class Numbers across terms and different end times", () => {
    const csv = [
      HEADER,
      row("COMP 790 001 01234 2269", "8/19/2026", "9:00 AM", "9:50 AM", "SN-FB009"),
      row("COMP 790 001 01234 2279", "8/18/2027", "9:00 AM", "9:50 AM", "SN-FB009"),
      row("COMP 790 001 01234 2269", "8/19/2026", "9:00 AM", "10:50 AM", "SN-FB009"),
    ].join("\n");
    const { reservations } = readExport(csv, ROOMS);
    expect(new Set(reservations.map((item) => item.reservation_id)).size).toBe(3);
    expect(reservations.map((item) => item.class_number)).toEqual(["01234", "01234", "01234"]);
    expect(reservations.map((item) => item.term_code)).toEqual(["2026FA", "2026FA", "2027FA"]);
  });

  it("retains combined aliases outside the scheduled buildings and keeps terms separate", () => {
    const csv = [
      HEADER,
      row("ENGL 268 001 BG 09428 2269", "8/19/2026", "2:30 PM", "3:45 PM", "AR-0121"),
      row("ENGL 268H 001 BG 09429 2269", "8/19/2026", "2:30 PM", "3:45 PM", "AR-0121"),
      row("ENGL 268 001 BG 09428 2279", "8/18/2027", "2:30 PM", "3:45 PM", "AR-0121"),
    ].join("\n");
    const { otherBuildingCourses } = readExport(csv, ROOMS);
    expect(otherBuildingCourses).toHaveLength(2);
    expect(otherBuildingCourses.find((item) => item.term === "2026FA")).toMatchObject({
      classNumber: "09428", combinedSections: [{ classNumber: "09429", code: "ENGL 268H", section: "001" }],
    });
    expect(otherBuildingCourses.find((item) => item.term === "2027FA")?.combinedSections).toEqual([]);
  });

  it("turns other bookings into one booking per date, held from setup to takedown", () => {
    const csv = [
      HEADER,
      row("Delta Sigma Pi Chapter", "8/14/2026", "6:30 PM", "8:30 PM", "SN-FB009", { setup: "6:15 PM", takedown: "8:45 PM", type: "Meeting", org: "Delta Sigma Pi" }),
      row("Delta Sigma Pi Chapter", "8/21/2026", "6:30 PM", "8:30 PM", "SN-FB009", { setup: "6:15 PM", takedown: "8:45 PM", type: "Meeting", org: "Delta Sigma Pi" }),
    ].join("\n");
    const { events, reservations } = readExport(csv, ROOMS);
    expect(reservations).toHaveLength(0);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ name: "Delta Sigma Pi Chapter", organization: "Delta Sigma Pi", date: "2026-08-14", start_time: "18:15", end_time: "20:45" });
    expect(events[0].description).toContain("Event 6:30 PM–8:30 PM");
    // Both dates belong to one series (the part before "_YYYYMMDD").
    expect(events[0].external_id.replace(/_\d{8}$/, "")).toBe(events[1].external_id.replace(/_\d{8}$/, ""));
  });

  it("treats the final exam of combined sections as one exam", () => {
    const csv = [
      HEADER,
      row("EXAM: ENGL 268 001 BG 9428 2269", "12/5/2026", "8:00 AM", "11:00 AM", "SN-FB009", { type: "Final Exam (LYNX Created)" }),
      row("EXAM: ENGL 268H 001 BG 9429 2269", "12/5/2026", "8:00 AM", "11:00 AM", "SN-FB009", { type: "Final Exam (LYNX Created)" }),
    ].join("\n");
    const { events } = readExport(csv, ROOMS);
    expect(events.map((e) => e.name)).toEqual(["EXAM: ENGL 268.001 / ENGL 268H.001"]);
  });

  it("lists classes in other buildings separately, as weekly meetings", () => {
    const formal = (r: string) => r.replace('"Some Hall, Room 1"', '"Hanes Art Center, Room 0121, GPC"');
    const csv = [
      HEADER,
      formal(row("COMP 110 001 7695 2269", "8/18/2026", "11:00 AM", "12:15 PM", "AR-0121", { title: "INTRO TO PROGRAMMING", exp: "300" })),
      formal(row("COMP 110 001 7695 2269", "8/27/2026", "11:00 AM", "12:15 PM", "AR-0121", { title: "INTRO TO PROGRAMMING", exp: "300" })),
      row("COMP 290 001 15196 2269", "8/18/2026", "1:00 PM", "2:00 PM", "SN-FB236"),
    ].join("\n");
    const { reservations, otherBuildingCourses } = readExport(csv, ROOMS);
    expect(reservations).toHaveLength(0);
    // FB236 is in Brooks, so it isn't an "other building" even though we don't schedule it.
    expect(otherBuildingCourses).toEqual([
      {
        term: "2026FA",
        classNumber: "7695",
        combinedSections: [],
        code: "COMP 110",
        section: "001",
        title: "Intro to Programming",
        building: "Hanes Art Center",
        room: "AR-0121",
        days: "TR",
        startTime: "11:00",
        endTime: "12:15",
        startDate: "2026-08-18",
        endDate: "2026-08-27",
        meetingDates: ["2026-08-18", "2026-08-27"],
        expectedEnrollment: 300,
      },
    ]);
  });

  it("accepts older exports without a Formal Name column", () => {
    const csv = [
      HEADER.replace(",Formal Name", ""),
      row("COMP 475 001 7301 2269", "8/18/2026", "9:30 AM", "10:45 AM", "SN-SN014").replace(',"Some Hall, Room 1"', ""),
      row("COMP 110 001 7695 2269", "8/18/2026", "11:00 AM", "12:15 PM", "AR-0121").replace(',"Some Hall, Room 1"', ""),
    ].join("\n");
    const { reservations, otherBuildingCourses } = readExport(csv, ROOMS);
    expect(reservations).toHaveLength(1);
    expect(otherBuildingCourses[0]).toMatchObject({ room: "AR-0121", building: "AR-0121" });
  });

  it("leaves out rows with no location or in rooms we don't schedule", () => {
    const csv = [
      HEADER,
      row("COMP 991 006 4241 2269", "8/17/2026", "8:00 AM", "8:50 AM", ""),
      row("COMP 110 001 7695 2269", "8/17/2026", "11:00 AM", "12:15 PM", "AR-0121"),
    ].join("\n");
    const { reservations, events, notes } = readExport(csv, ROOMS);
    expect(reservations).toHaveLength(0);
    expect(events).toHaveLength(0);
    expect(notes[0]).toMatch(/^1 rows had no location/);
    expect(notes[1]).toContain("AR-0121 (1)");
  });

  it("names missing columns", () => {
    expect(() => readExport("Event Name,Day\nX,8/1/2026", ROOMS)).toThrow(/missing columns: Setup/);
  });
});
