import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ transaction: vi.fn(), execute: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: m.transaction } }));
import { withRoomOccupancyWrite } from "./occupancy-write";

beforeEach(() => { vi.clearAllMocks(); m.transaction.mockImplementation(async (run) => run({ $executeRaw: m.execute })); m.execute.mockResolvedValue(1); });

describe("room occupancy transaction", () => {
  it("takes unique room locks in stable order before reading or writing", async () => {
    const events: string[] = [];
    m.execute.mockImplementation(async (_sql, key: string) => { events.push(key); return 1; });
    const value = await withRoomOccupancyWrite(["z-room", null, "a-room", "z-room"], async () => { events.push("read then write"); return "saved"; });
    expect(value).toBe("saved");
    expect(events).toEqual(["comp523:room:a-room", "comp523:room:z-room", "read then write"]);
    expect(m.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "ReadCommitted" }));
  });
  it("does not enter the critical operation if a room lock cannot be obtained", async () => {
    const operation = vi.fn(); m.execute.mockRejectedValue(new Error("lock unavailable"));
    await expect(withRoomOccupancyWrite(["room"], operation)).rejects.toThrow("lock unavailable");
    expect(operation).not.toHaveBeenCalled();
  });
  it("locks the edited entity before every room, including an empty room set", async () => {
    const keys: string[] = [];
    m.execute.mockImplementation(async (_sql, key: string) => { keys.push(key); return 1; });
    await withRoomOccupancyWrite([], async () => "saved", { kind: "meeting", id: "unassigned" });
    expect(keys).toEqual(["comp523:meeting:unassigned"]);
  });
});
