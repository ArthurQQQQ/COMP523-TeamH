import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceAccess } from "./workspace-access";

const db = vi.hoisted(() => ({
  instructorProfile: { findUnique: vi.fn(), update: vi.fn() },
  room: { findMany: vi.fn(), count: vi.fn() },
  assignmentHistory: { findMany: vi.fn() },
  accessAudit: { create: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { changeOwnPreferences, facultyAccount } from "./faculty-account";

const access: WorkspaceAccess = { email: "faculty@unc.edu", role: "FACULTY", unitId: "unit", instructorId: "linked-instructor", unit: { id: "unit", name: "Computer Science", school: "UNC" }, source: "grant" };
const preferences = { preferredRoomIds: ["room-a"], preferredBuilding: "SN", requiredFeatures: ["Projector"], notes: "Confirmed by the account owner" };

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((callback) => callback(db));
  db.room.findMany.mockResolvedValue([{ id: "room-a", name: "SN011" }]);
  db.room.count.mockResolvedValue(1);
  db.assignmentHistory.findMany.mockResolvedValue([{ id: "own-history", instructorId: "linked-instructor" }]);
  db.instructorProfile.findUnique.mockResolvedValue({ id: "linked-instructor", name: "Faculty", email: "faculty@unc.edu" });
  db.instructorProfile.update.mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data }));
});

describe("faculty account ownership", () => {
  it("saves validated advisory meeting windows for the linked profile and includes them in its audit", async () => {
    const preferredTimeWindows = [{ days: ["MON", "WED"], startMinute: 540, endMinute: 660 }];
    await changeOwnPreferences({ ...preferences, preferredTimeWindows }, access);
    expect(db.instructorProfile.update).toHaveBeenCalledWith({ where: { id: access.instructorId }, data: { ...preferences, preferredTimeWindows } });
    expect(db.accessAudit.create.mock.calls[0][0].data.details.preferredTimeWindows).toEqual(preferredTimeWindows);
    for (const windows of [[{ days: [], startMinute: 540, endMinute: 600 }], [{ days: ["MON"], startMinute: 600, endMinute: 540 }], [{ days: ["MON"], startMinute: 540, endMinute: 600, seniority: 99 }]]) await expect(changeOwnPreferences({ ...preferences, preferredTimeWindows: windows }, access)).rejects.toMatchObject({ status: 400 });
    expect(db.instructorProfile.update).toHaveBeenCalledTimes(1);
  });
  it("loads only the administrator-linked profile and that profile's history", async () => {
    const result = await facultyAccount(access);
    expect(result).toMatchObject({ email: "faculty@unc.edu", role: "FACULTY", instructor: { id: "linked-instructor" }, history: [{ id: "own-history" }] });
    expect(db.instructorProfile.findUnique).toHaveBeenCalledWith({ where: { id: "linked-instructor" } });
    expect(db.assignmentHistory.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { instructorId: "linked-instructor" } }));
    expect(result.note).toContain("App sign-in dates do not establish when you joined UNC");
  });
  it("does not query anyone's profile or history for an unlinked account", async () => {
    const result = await facultyAccount({ ...access, instructorId: null });
    expect(result.instructor).toBeNull();
    expect(result.history).toEqual([]);
    expect(db.instructorProfile.findUnique).not.toHaveBeenCalled();
    expect(db.assignmentHistory.findMany).not.toHaveBeenCalled();
  });
  it("allows a viewer to read their linked profile without granting write access", async () => {
    const viewer = { ...access, role: "VIEWER" as const };
    expect((await facultyAccount(viewer)).instructor).toMatchObject({ id: "linked-instructor" });
    await expect(changeOwnPreferences(preferences, viewer)).rejects.toMatchObject({ status: 403 });
    expect(db.room.count).not.toHaveBeenCalled();
    expect(db.instructorProfile.update).not.toHaveBeenCalled();
    expect(db.accessAudit.create).not.toHaveBeenCalled();
  });
  it.each(["instructorId", "email", "role", "uncStartDate", "affiliationSource", "affiliationConfirmedAt", "affiliationConfirmedBy"])("rejects a client attempt to set protected identity or affiliation metadata (%s)", async (field) => {
    await expect(changeOwnPreferences({ ...preferences, [field]: "spoofed" }, access)).rejects.toMatchObject({ status: 400 });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.instructorProfile.update).not.toHaveBeenCalled();
  });
  it("forces the linked profile ID and verified account audit actor when saving preferences", async () => {
    const result = await changeOwnPreferences(preferences, access);
    expect(result).toMatchObject({ id: "linked-instructor", preferredRoomIds: ["room-a"] });
    expect(db.instructorProfile.update).toHaveBeenCalledWith({ where: { id: "linked-instructor" }, data: preferences });
    expect(db.accessAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ actorEmail: "faculty@unc.edu", targetEmail: "faculty@unc.edu", action: "OWN_PREFERENCES_UPDATED", details: expect.objectContaining({ instructorId: "linked-instructor", preferredRoomIds: ["room-a"] }) }) });
  });
  it("rejects unrecorded or duplicate preferred rooms before updating the profile", async () => {
    db.room.count.mockResolvedValueOnce(0);
    await expect(changeOwnPreferences(preferences, access)).rejects.toMatchObject({ status: 400 });
    await expect(changeOwnPreferences({ ...preferences, preferredRoomIds: ["room-a", "room-a"] }, access)).rejects.toMatchObject({ status: 400 });
    expect(db.instructorProfile.update).not.toHaveBeenCalled();
    expect(db.accessAudit.create).not.toHaveBeenCalled();
  });
  it("returns 404 if an administrator-linked profile was removed before the save", async () => {
    db.instructorProfile.findUnique.mockResolvedValueOnce(null);
    await expect(changeOwnPreferences(preferences, access)).rejects.toMatchObject({ status: 404 });
    expect(db.instructorProfile.update).not.toHaveBeenCalled();
    expect(db.accessAudit.create).not.toHaveBeenCalled();
  });
  it("requires a linked instructor even for an administrator's self-service preferences", async () => {
    await expect(changeOwnPreferences(preferences, { ...access, role: "ADMIN", instructorId: null })).rejects.toMatchObject({ status: 403 });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
