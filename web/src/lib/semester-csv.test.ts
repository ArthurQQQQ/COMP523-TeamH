import { describe, expect, it } from "vitest";
import { parseSemesterCsv } from "./semester-csv";

const header = "id,title,enrollment,days,start,end,startDate,endDate";
const row = "COMP-1,Example course,30,MWF,09:00,09:50,2026-08-17,2026-12-07";

describe("parseSemesterCsv", () => {
  it("reads BOM, CRLF, quoted commas, escaped quotes and the optional building column", () => {
    const csv = '\uFEFF' + header + ',preferredBuilding\r\nCOMP-1,"Topics, ""Theory""",30,"MON,WED",9:00am,9:50am,2026-08-17,2026-12-07,FB\r\n';
    expect(parseSemesterCsv(csv)).toEqual([{
      id: "COMP-1", title: 'Topics, "Theory"', enrollment: 30, days: ["MON", "WED"], startMinute: 540, endMinute: 590, startDate: "2026-08-17", endDate: "2026-12-07", preferredBuilding: "FB",
    }]);
  });

  it("accepts columns in another order and an omitted preferredBuilding column", () => {
    const csv = "title,id,days,enrollment,end,start,endDate,startDate\nExample,COMP-1,TR,20,14:00,13:00,2026-12-07,2026-08-17";
    expect(parseSemesterCsv(csv)[0]).toMatchObject({ id: "COMP-1", days: ["TUE", "THU"], startMinute: 780, endMinute: 840 });
    expect(parseSemesterCsv(`${header}\n${row}`)[0].preferredBuilding).toBeUndefined();
  });

  it("preserves quoted line breaks in a title", () => {
    const csv = `${header}\r\nCOMP-1,"Lecture\r\nWorkshop",30,MON,09:00,10:00,2026-10-05,2026-10-05`;
    expect(parseSemesterCsv(csv)[0].title).toBe("Lecture\nWorkshop");
  });

  it("imports optional meeting exclusions without requiring them on other rows", () => {
    const csv = `${header},excludedDates\n${row},2026-11-27 | 2026-11-25\n${row.replace("COMP-1", "COMP-2")},`;
    const [first, second] = parseSemesterCsv(csv);
    expect(first.excludedDates).toEqual(["2026-11-25", "2026-11-27"]);
    expect(second.excludedDates).toBeUndefined();
  });

  it.each([
    ["2026-11-31", /valid calendar date/],
    ["2026-11-25|2026-11-25", /duplicate excluded date/i],
    ["2026-12-09", /outside the.*date range/i],
    ["2026-11-26", /does not match.*meeting days/i],
    ["2026-11-25|", /ISO date/],
  ])("rejects invalid excludedDates value %s", (dates, message) => {
    expect(() => parseSemesterCsv(`${header},excludedDates\n${row},${dates}`)).toThrow(message);
  });

  it("rejects a course whose only meeting is excluded", () => {
    const onlyMeeting = row.replace("2026-08-17,2026-12-07", "2026-11-25,2026-11-25");
    expect(() => parseSemesterCsv(`${header},excludedDates\n${onlyMeeting},2026-11-25`)).toThrow(/no meeting dates remain/i);
  });

  it("allows 24:00 as an end, but never a start or a reversed interval", () => {
    const csv = `${header}\nCOMP-1,Evening class,10,MON,23:00,24:00,2026-10-05,2026-10-05`;
    expect(parseSemesterCsv(csv)[0]).toMatchObject({ startMinute: 1380, endMinute: 1440 });
    expect(() => parseSemesterCsv(csv.replace("23:00,24:00", "24:00,24:00"))).toThrow(/time/);
    expect(() => parseSemesterCsv(csv.replace("23:00,24:00", "23:00,01:00"))).toThrow(/integer minutes/);
  });

  it.each([
    ["id,title,title,days,start,end,startDate,endDate", /duplicate headers/],
    ["title,enrollment,days,start,end,startDate,endDate", /missing required headers: id/],
    [`${header},mystery`, /unknown headers/],
  ])("rejects invalid headers: %s", (badHeader, message) => {
    expect(() => parseSemesterCsv(`${badHeader}\n${row}`)).toThrow(message);
  });

  it.each(["", header, `${header}\n\r\n`])("rejects empty imports", (csv) => {
    expect(() => parseSemesterCsv(csv)).toThrow(/header row|at least one/);
  });

  it("rejects malformed quoting and rows with missing or extra fields", () => {
    expect(() => parseSemesterCsv(`${header}\nCOMP-1,"Unclosed`)).toThrow(/unterminated/);
    expect(() => parseSemesterCsv(`${header}\nCOMP-1,"Title"oops,30,MON,09:00,10:00,2026-10-05,2026-10-05`)).toThrow(/closing quote/);
    expect(() => parseSemesterCsv(`${header}\nCOMP-1,Ti"tle,30,MON,09:00,10:00,2026-10-05,2026-10-05`)).toThrow(/quote must begin/);
    expect(() => parseSemesterCsv(`${header}\nCOMP-1,Missing fields`)).toThrow(/expected 8 fields/);
    expect(() => parseSemesterCsv(`${header}\n${row},extra`)).toThrow(/expected 8 fields/);
  });

  it.each(["0", "-1", "2.5", "3e1", "NaN", "9007199254740992"])("rejects invalid enrollment %s", (enrollment) => {
    expect(() => parseSemesterCsv(`${header}\n${row.replace(",30,", `,${enrollment},`)}`)).toThrow(/positive integer/);
  });

  it("rejects duplicate IDs, invalid dates, invalid days and empty required values", () => {
    expect(() => parseSemesterCsv(`${header}\n${row}\n${row}`)).toThrow(/Duplicate request id/);
    expect(() => parseSemesterCsv(`${header}\n${row.replace("2026-08-17", "2026-02-30")}`)).toThrow(/valid calendar date/);
    expect(() => parseSemesterCsv(`${header}\n${row.replace("MWF", "XYZ")}`)).toThrow(/Can't read days/);
    expect(() => parseSemesterCsv(`${header}\n${row.replace("Example course", "")}`)).toThrow(/title is required/);
  });
});

it("preserves scoped Class Number and explicit instructor preferences", () => {
  const csv = `${header},term,classNumber,instructorId,preferredRoomIds,requiredFeatures\n${row},2026FA,00079,instructor-1,room-1|room-2,projector|whiteboard`;
  expect(parseSemesterCsv(csv)[0]).toMatchObject({ term: "2026FA", classNumber: "00079", instructorId: "instructor-1", preferredRoomIds: ["room-1", "room-2"], requiredFeatures: ["projector", "whiteboard"] });
  expect(() => parseSemesterCsv(csv.replace(",2026FA,", ",,"))).toThrow(/explicit term/);
  expect(() => parseSemesterCsv(csv + "\n" + csv.split("\n")[1].replace("COMP-1", "COMP-2"))).toThrow(/duplicates term and Class Number/);
});

it("accepts explicit historical course and instructor identity without past Class Numbers", () => {
  const csv = `${header},term,courseCode,courseTopic,instructorName\n${row},2027SP,COMP89H,Special Topics: Computer Vision,Jan Prins`;
  expect(parseSemesterCsv(csv)[0]).toMatchObject({ term: "2027SP", courseCode: "COMP 89H", courseTopic: "Special Topics: Computer Vision", instructorName: "Jan Prins" });
  expect(parseSemesterCsv(csv)[0]).not.toHaveProperty("classNumber");
  expect(() => parseSemesterCsv(csv.replace("COMP89H", "COMP 89H / COMP 89"))).toThrow(/courseCode/);
  expect(() => parseSemesterCsv(`${header},publishedTeachingRooms\n${row},SN014`)).toThrow(/unknown headers/);
});
