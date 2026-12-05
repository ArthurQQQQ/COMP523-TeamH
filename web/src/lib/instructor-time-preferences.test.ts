import { describe, expect, it } from "vitest";
import { PreferredTimeWindows, fitsPreferredTimeWindows } from "./instructor-time-preferences";

describe("advisory instructor time windows", () => {
  it("supports an explicit 24:00 end-of-day boundary without accepting a start at 24:00", () => {
    expect(PreferredTimeWindows.safeParse([{ days: ["MON"], startMinute: 540, endMinute: 1440 }]).success).toBe(true);
    expect(PreferredTimeWindows.safeParse([{ days: ["MON"], startMinute: 1440, endMinute: 1440 }]).success).toBe(false);
  });
  it.each([
    [{ days: [], startMinute: 540, endMinute: 600 }], [{ days: ["MON", "MON"], startMinute: 540, endMinute: 600 }],
    [{ days: ["MO"], startMinute: 540, endMinute: 600 }], [{ days: ["MON"], startMinute: 600, endMinute: 540 }],
    [{ days: ["MON"], startMinute: 540.5, endMinute: 600 }], [{ days: ["MON"], startMinute: 540, endMinute: 1441 }],
    [{ days: ["MON"], startMinute: 540, endMinute: 600, priority: 99 }],
  ])("rejects invalid or injected windows %j", (input) => expect(PreferredTimeWindows.safeParse(input).success).toBe(false));
  it("requires coverage of each actual meeting day, allows exact boundaries and treats no preference as unknown", () => {
    const windows = PreferredTimeWindows.parse([{ days: ["MON"], startMinute: 540, endMinute: 600 }, { days: ["WED"], startMinute: 540, endMinute: 600 }]);
    expect(fitsPreferredTimeWindows(windows, { days: ["MON", "WED"], startMinute: 540, endMinute: 600 })).toBe(true);
    expect(fitsPreferredTimeWindows(windows, { days: ["MON", "FRI"], startMinute: 540, endMinute: 600 })).toBe(false);
    expect(fitsPreferredTimeWindows(windows, { days: ["MON"], startMinute: 590, endMinute: 610 })).toBe(false);
    expect(fitsPreferredTimeWindows([], { days: ["FRI"], startMinute: 540, endMinute: 600 })).toBe(true);
  });
});
