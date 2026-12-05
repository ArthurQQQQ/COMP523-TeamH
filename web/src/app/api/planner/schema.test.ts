import { expect, it } from "vitest";
import { CopyBody, ImportBody, SectionBody } from "./schema";

const section = { term: "2027SP", code: "COMP 211", section: "001", title: "Fictional systems", expectedEnrollment: 20, roomId: "room", days: ["MON"], startMinute: 540, endMinute: 590, startDate: "2027-01-11", endDate: "2027-05-03", planStatus: "DRAFT" };
it.each(["2027-02-29", "2027-02-31", "2027-13-01", "2027-01-00", "not-a-date"])("rejects impossible calendar date %s in every planner date input", (date) => {
  expect(SectionBody.safeParse({ ...section, startDate: date }).success).toBe(false);
  expect(CopyBody.safeParse({ from: "2026FA", to: "2027SP", startDate: date, endDate: "2027-05-03", keepRooms: false }).success).toBe(false);
  expect(ImportBody.safeParse({ term: "2027SP", text: "rows", endDate: date }).success).toBe(false);
});
it("accepts a leap day and rejects reversed planner ranges", () => {
  expect(SectionBody.safeParse({ ...section, term: "2028SP", startDate: "2028-02-29", endDate: "2028-03-06" }).success).toBe(true);
  expect(SectionBody.safeParse({ ...section, startDate: "2027-05-04" }).success).toBe(false);
  expect(ImportBody.safeParse({ term: "2027SP", text: "rows", startDate: "2027-05-04", endDate: "2027-01-11" }).success).toBe(false);
  expect(CopyBody.safeParse({ from: "2026FA", to: "2027SP", startDate: "2027-05-04", endDate: "2027-01-11", keepRooms: true }).success).toBe(false);
});
