import { describe, expect, it } from "vitest";
import { reconcileMeetingIdentities, sectionIdentities } from "./twentyfive-live-identity";
import { mapReservation } from "@/integrations/twentyfive-live/map";
import type { TwentyFiveLiveReservation } from "@/integrations/twentyfive-live/types";

const pattern = {
  roomId: "old-room", days: ["MON", "WED"], startMinute: 540, endMinute: 590,
  startDate: new Date("2026-08-17T00:00:00Z"), endDate: new Date("2026-12-02T00:00:00Z"),
};

describe("25Live meeting identity reconciliation", () => {
  it("preserves a legacy meeting ID after a room and time move", () => {
    const result = reconcileMeetingIdentities(
      [{ ...pattern, externalId: "new-source-id", roomId: "new-room", startMinute: 600, endMinute: 650 }],
      [{ ...pattern, id: "stable-id", externalId: "legacy-source-id" }],
    );
    expect(result.get("new-source-id")).toBe("stable-id");
  });

  it("matches unchanged patterns before pairing a changed pattern", () => {
    const unchanged = { ...pattern, roomId: "second-room", startMinute: 800, endMinute: 850 };
    const result = reconcileMeetingIdentities([
      { ...pattern, externalId: "moved", roomId: "new-room" },
      { ...unchanged, externalId: "new-format-unchanged" },
    ], [
      { ...pattern, id: "a", externalId: "old-a" },
      { ...unchanged, id: "b", externalId: "old-b" },
    ]);
    expect(Object.fromEntries(result)).toEqual({ "new-format-unchanged": "b", moved: "a" });
  });

  it("rejects ambiguity when several source patterns move at once", () => {
    expect(() => reconcileMeetingIdentities([
      { ...pattern, externalId: "new-a", roomId: "new-room" },
      { ...pattern, externalId: "new-b", roomId: "other-new-room" },
    ], [
      { ...pattern, id: "a", externalId: "old-a" },
      { ...pattern, id: "b", externalId: "old-b", startMinute: 800 },
    ])).toThrow(/More than one weekly pattern changed/);
  });

  it("uses retained aliases to distinguish several moved meetings", () => {
    const result = reconcileMeetingIdentities([
      { ...pattern, externalId: "new-a", aliasMeetingId: "a", roomId: "new-room" },
      { ...pattern, externalId: "new-b", aliasMeetingId: "b", roomId: "other-room" },
    ], [
      { ...pattern, id: "a", externalId: "original-a" },
      { ...pattern, id: "b", externalId: "original-b" },
    ]);
    expect(Object.fromEntries(result)).toEqual({ "new-a": "a", "new-b": "b" });
  });

  it("does not let two incoming records overwrite the same stored meeting", () => {
    expect(() => reconcileMeetingIdentities([
      { ...pattern, externalId: "new-a", aliasMeetingId: "a" },
      { ...pattern, externalId: "new-b", aliasMeetingId: "a", roomId: "other-room" },
    ], [{ ...pattern, id: "a", externalId: "original" }])).toThrow(/same stored meeting/);
  });

  it("rejects duplicate source patterns even when their identifiers differ", () => {
    expect(() => reconcileMeetingIdentities([
      { ...pattern, externalId: "new-a" }, { ...pattern, externalId: "new-b" },
    ], [{ ...pattern, id: "a", externalId: "new-a" }])).toThrow(/same course meeting pattern/);
  });

  it("creates additional meetings only when no unmatched old pattern remains", () => {
    const result = reconcileMeetingIdentities([
      { ...pattern, externalId: "a" }, { ...pattern, externalId: "new", roomId: "other-room" },
    ], [{ ...pattern, id: "stable-id", externalId: "a" }]);
    expect(result.get("a")).toBe("stable-id");
    expect(result.has("new")).toBe(false);
  });
});

describe("course source identities", () => {
  it("keeps the term and leading zeros for every combined section", () => {
    const raw: TwentyFiveLiveReservation = {
      reservation_id: "source", event_name: "ENGL 268 001 BG 09428 2269", term_code: "2026FA",
      subject: "ENGL", catalog_number: "268", section: "001", class_number: "09428",
      title: "Combined course", expected_head_count: 30, space_id: 1,
      meeting_pattern: { days: "MW", start_time: "09:00", end_time: "09:50" },
      start_date: "2026-08-17", end_date: "2026-12-02",
      combined_sections: [{ class_number: "09429", subject: "ENGL", catalog_number: "268H", section: "001" }],
    };
    expect(sectionIdentities(mapReservation(raw)).map((item) => item.externalId)).toEqual(["class:2026FA:09428", "class:2026FA:09429"]);
    expect(sectionIdentities(mapReservation({ ...raw, term_code: "2027FA" }))[0].externalId).toBe("class:2027FA:09428");
  });
});
