import { describe, expect, it } from "vitest";
import reservations from "../../../fixtures/25live/demo/reservations.json";
import { mapReservation } from "./map";
import type { TwentyFiveLiveReservation } from "./types";

describe("mapReservation", () => {
  it("maps every fixture reservation", () => {
    for (const r of reservations as TwentyFiveLiveReservation[]) expect(() => mapReservation(r)).not.toThrow();
  });

  it("converts the meeting pattern", () => {
    const m = mapReservation((reservations as TwentyFiveLiveReservation[]).find((r) => r.reservation_id === "R-1007")!);
    expect(m).toMatchObject({ code: "COMP 523", section: "001", days: ["TUE", "THU"], startMinute: 930, endMinute: 1005, spaceId: 101 });
  });

  it("retains exact dates and rejects nonexistent source dates", () => {
    const base = (reservations as TwentyFiveLiveReservation[]).find((r) => r.reservation_id === "R-1007")!;
    const raw = { ...base, start_date: "2026-08-18", end_date: "2026-08-27", meeting_dates: ["2026-08-18", "2026-08-27"] };
    expect(mapReservation(raw).meetingDates).toEqual(["2026-08-18", "2026-08-27"]);
    expect(() => mapReservation({ ...raw, meeting_dates: ["2026-08-19"] })).toThrow(/outside its meeting pattern/);
    expect(() => mapReservation({ ...raw, meeting_dates: [] })).toThrow(/nonempty/);
    expect(() => mapReservation({ ...raw, start_date: "2026-02-30" })).toThrow(/valid YYYY-MM-DD/);
  });
});
