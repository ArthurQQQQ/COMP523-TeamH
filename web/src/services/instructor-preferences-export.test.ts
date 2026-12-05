import { beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ profiles: vi.fn(), rooms: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { instructorProfile: { findMany: db.profiles }, room: { findMany: db.rooms } } }));
import { instructorPreferencesCsv, instructorPreferencesExport } from "./instructor-preferences-export";
const profile = { id: "profile", name: "Alex Exampleton", email: "alex@example.invalid", preferredRoomIds: ["room", "missing"], preferredBuilding: "FB", requiredFeatures: ["Projector"], preferredTimeWindows: [{ days: ["MON"], startMinute: 540, endMinute: 600 }], notes: 'A note, with "quotes"\nand another line' };
beforeEach(() => { vi.resetAllMocks(); db.profiles.mockResolvedValue([profile, { ...profile, id: "empty", preferredRoomIds: [], preferredBuilding: null, requiredFeatures: [], preferredTimeWindows: [], notes: null }]); db.rooms.mockResolvedValue([{ id: "room", name: "FB007" }]); });
describe("complete preference export", () => {
  it("includes empty profiles and resolves names without losing unknown IDs or advisory times", async () => {
    const data = await instructorPreferencesExport();
    expect(data.total).toBe(2);
    expect(data.instructors[0]).toMatchObject({ preferredRoomNames: ["FB007"], unresolvedPreferredRoomIds: ["missing"], preferredTimeWindows: profile.preferredTimeWindows, timeZone: "America/New_York", timePreferencePolicy: "advisory_fixed_course_times_preserved" });
    expect(data.instructors[1].preferredTimeWindows).toEqual([]);
    const csv = instructorPreferencesCsv(data);
    expect(csv).toContain("preferred_time_windows_json"); expect(csv).toContain('"A note, with ""quotes""\nand another line"');
    expect(csv.endsWith("\r\n")).toBe(true);
  });
  it("neutralizes spreadsheet formulas in free-text cells", async () => {
    db.profiles.mockResolvedValue([{ ...profile, name: " =1+1", notes: "@SUM(A1)" }]);
    const csv = instructorPreferencesCsv(await instructorPreferencesExport());
    expect(csv).toContain("' =1+1"); expect(csv).toContain("'@SUM(A1)");
  });
  it("fails rather than exporting partial or malformed preference records", async () => {
    db.profiles.mockResolvedValueOnce(Array.from({ length: 50_001 }, () => profile));
    await expect(instructorPreferencesExport()).rejects.toMatchObject({ status: 400 });
    db.profiles.mockResolvedValueOnce([{ ...profile, preferredTimeWindows: [{ days: [], startMinute: 600, endMinute: 540 }] }]);
    await expect(instructorPreferencesExport()).rejects.toMatchObject({ status: 400 });
  });
});
