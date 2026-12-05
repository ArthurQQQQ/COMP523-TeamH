import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  room: { findUnique: vi.fn(), findMany: vi.fn() },
  instructorProfile: { findUnique: vi.fn(), findMany: vi.fn() },
  roomEvaluation: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { recordRoomEvaluation, roomEvaluationHistory } from "./room-evaluations";

const input = { roomId: "room-a", observedOn: "2026-11-01", overall: 4, source: "Dated equipment inspection" };

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((callback) => callback(db));
  db.room.findUnique.mockResolvedValue({ id: "room-a" });
  db.roomEvaluation.create.mockImplementation(({ data }) => Promise.resolve({ id: "created", ...data }));
});

describe("room evaluation history persistence", () => {
  it("takes the actor from the server, leaves unprovided dimensions unknown and defaults to unconfirmed", async () => {
    const record = await recordRoomEvaluation(input, "ADMIN@UNC.EDU");
    expect(record).toMatchObject({ recordedBy: "admin@unc.edu", confirmed: false, equipment: null, acoustics: null, source: input.source });
    await expect(recordRoomEvaluation({ ...input, recordedBy: "other@unc.edu", confirmed: true }, "admin@unc.edu")).rejects.toMatchObject({ status: 400 });
    expect(db.roomEvaluation.create).toHaveBeenCalledTimes(1);
  });
  it.each([
    { overall: 0 }, { overall: 6 }, { equipment: 1.5 }, { observedOn: "2026-02-30" },
    { observedOn: "2099-01-01" }, { source: " " }, { term: "fall" },
  ])("rejects invalid observation data without writing (%j)", async (invalid) => {
    await expect(recordRoomEvaluation({ ...input, ...invalid }, "admin@unc.edu")).rejects.toMatchObject({ status: 400 });
    expect(db.roomEvaluation.create).not.toHaveBeenCalled();
  });
  it("requires a valid server identity and recorded references", async () => {
    await expect(recordRoomEvaluation(input, "not-an-email")).rejects.toMatchObject({ status: 403 });
    db.room.findUnique.mockResolvedValueOnce(null);
    await expect(recordRoomEvaluation(input, "admin@unc.edu")).rejects.toMatchObject({ status: 400 });
    db.instructorProfile.findUnique.mockResolvedValueOnce(null);
    await expect(recordRoomEvaluation({ ...input, instructorId: "missing" }, "admin@unc.edu")).rejects.toMatchObject({ status: 400 });
    expect(db.roomEvaluation.create).not.toHaveBeenCalled();
  });
  it("writes a correction as a new observation and retains the original record", async () => {
    db.roomEvaluation.findUnique.mockResolvedValueOnce({ id: "prior", roomId: "room-a" }).mockResolvedValueOnce(null);
    await recordRoomEvaluation({ ...input, supersedesId: "prior", overall: 5 }, "admin@unc.edu");
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(db.roomEvaluation.create).toHaveBeenCalledWith({ data: expect.objectContaining({ supersedesId: "prior", overall: 5, recordedBy: "admin@unc.edu" }) });
  });
  it("rejects a stale correction or a correction referring to another room", async () => {
    db.roomEvaluation.findUnique.mockResolvedValueOnce({ id: "prior", roomId: "room-b" });
    await expect(recordRoomEvaluation({ ...input, supersedesId: "prior" }, "admin@unc.edu")).rejects.toMatchObject({ status: 400 });
    db.roomEvaluation.findUnique.mockResolvedValueOnce({ id: "prior", roomId: "room-a" }).mockResolvedValueOnce({ id: "newer" });
    await expect(recordRoomEvaluation({ ...input, supersedesId: "prior" }, "admin@unc.edu")).rejects.toMatchObject({ status: 409 });
    expect(db.roomEvaluation.create).not.toHaveBeenCalled();
  });
  it.each(["P2002", "P2034"])("returns a retryable conflict if concurrent corrections collide (%s)", async (code) => {
    db.$transaction.mockRejectedValueOnce({ code });
    await expect(recordRoomEvaluation({ ...input, supersedesId: "prior" }, "admin@unc.edu")).rejects.toMatchObject({ status: 409 });
  });
  it("exports complete immutable history and rejects a partial oversized export", async () => {
    db.room.findMany.mockResolvedValue([{ id: "room-a", name: "SN011" }]);
    db.instructorProfile.findMany.mockResolvedValue([]);
    db.roomEvaluation.findMany.mockResolvedValue([{ id: "prior", ...input, instructorId: null, term: null, room: { name: "SN011" }, instructor: null, observedOn: new Date("2026-11-01T00:00:00Z"), equipment: null, acoustics: null, layout: null, accessibility: null, comment: null, confirmed: true, recordedBy: "admin@unc.edu", createdAt: new Date("2026-11-02T00:00:00Z"), supersedesId: null }]);
    const history = await roomEvaluationHistory("room-a");
    expect(history.evaluations[0]).toMatchObject({ roomName: "SN011", observedOn: "2026-11-01", recordedBy: "admin@unc.edu" });
    expect(history.summaries[0]).toMatchObject({ confirmed: 1, averages: { overall: 4 } });
    db.roomEvaluation.findMany.mockResolvedValue(Array(50_001));
    await expect(roomEvaluationHistory("room-a")).rejects.toMatchObject({ status: 400 });
  });
  it("forces faculty observations to their linked profile and rejects confirmed or other-instructor submissions", async () => {
    db.instructorProfile.findUnique.mockResolvedValue({ id: "own" });
    const result = await recordRoomEvaluation(input, "faculty@unc.edu", "own");
    expect(result).toMatchObject({ instructorId: "own", confirmed: false, recordedBy: "faculty@unc.edu" });
    await expect(recordRoomEvaluation({ ...input, confirmed: true }, "faculty@unc.edu", "own")).rejects.toMatchObject({ status: 403 });
    await expect(recordRoomEvaluation({ ...input, instructorId: "other" }, "faculty@unc.edu", "own")).rejects.toMatchObject({ status: 403 });
    expect(db.roomEvaluation.create).toHaveBeenCalledTimes(1);
  });
  it.each([
    { instructorId: "another", recordedBy: "faculty@unc.edu", confirmed: false },
    { instructorId: "own", recordedBy: "someone@unc.edu", confirmed: false },
    { instructorId: "own", recordedBy: "faculty@unc.edu", confirmed: true },
  ])("denies faculty corrections to another actor's or confirmed evidence (%j)", async (previous) => {
    db.instructorProfile.findUnique.mockResolvedValue({ id: "own" });
    db.roomEvaluation.findUnique.mockResolvedValueOnce({ id: "prior", roomId: "room-a", ...previous });
    await expect(recordRoomEvaluation({ ...input, supersedesId: "prior" }, "faculty@unc.edu", "own")).rejects.toMatchObject({ status: 403 });
    expect(db.roomEvaluation.create).not.toHaveBeenCalled();
  });
  it("filters faculty history and summary input in the database before returning any records", async () => {
    db.room.findMany.mockResolvedValue([{ id: "room-a", name: "SN011" }]);
    db.instructorProfile.findMany.mockResolvedValue([{ id: "own", name: "Faculty" }]);
    db.roomEvaluation.findMany.mockResolvedValue([]);
    const result = await roomEvaluationHistory("room-a", "own");
    expect(result.scope).toBe("own");
    expect(result.note).toContain("Only your linked instructor observations");
    expect(db.roomEvaluation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { roomId: "room-a", instructorId: "own" } }));
    expect(db.instructorProfile.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "own" } }));
  });
});
