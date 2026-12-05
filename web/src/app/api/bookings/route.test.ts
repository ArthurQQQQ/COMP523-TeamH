import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ access: vi.fn(), admin: vi.fn(), create: vi.fn(), update: vi.fn(), cancel: vi.fn() }));
vi.mock("@/auth", () => ({ requireWorkspaceAccess: m.access, requireAdmin: m.admin }));
vi.mock("@/services/bookings", () => ({ createBooking: m.create, updateBooking: m.update, cancelBookings: m.cancel }));
import { POST } from "./route";
import { PATCH } from "./[id]/route";
import { POST as CANCEL } from "./cancel/route";
import { ServiceError } from "@/services/errors";
const body = { roomId: "room", title: "Own meeting", startDate: "2027-01-11", startMinute: 540, endMinute: 600 };
const access = { email: "faculty@unc.edu", role: "FACULTY", instructorId: "own", unitId: null, unit: null, source: "grant" };
const request = (data: unknown, method = "POST") => new Request("http://localhost/api/bookings", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
const routes = [
  { name: "create", run: (data: unknown) => POST(request(data)), payload: body, action: m.create },
  { name: "edit", run: (data: unknown) => PATCH(request(data, "PATCH"), { params: Promise.resolve({ id: "own" }) }), payload: body, action: m.update },
  { name: "cancel", run: (data: unknown) => CANCEL(request(data)), payload: { ids: ["own"] }, action: m.cancel },
];
beforeEach(() => {
  vi.resetAllMocks(); m.access.mockResolvedValue(access); m.admin.mockResolvedValue(null);
  m.create.mockResolvedValue({ booking: { id: "own" }, conflicts: [] }); m.update.mockResolvedValue({ booking: { id: "own" }, conflicts: [] }); m.cancel.mockResolvedValue({ cancelled: 1 });
});
describe.each(routes)("$name booking authority", ({ run, payload, action, name }) => {
  it("allows faculty with a server-inferred actor and own-only scope", async () => {
    expect((await run(payload)).status).toBe(200);
    if (name === "create") expect(action).toHaveBeenCalledWith(body, { actor: access.email, ownerOnly: true, dryRun: undefined });
    if (name === "edit") expect(action).toHaveBeenCalledWith("own", body, { actor: access.email, ownerOnly: true, dryRun: undefined });
    if (name === "cancel") expect(action).toHaveBeenCalledWith(["own"], { actor: access.email, ownerOnly: true });
  });
  it.each(["VIEWER", null])("rejects viewer or unsigned callers before services (%s)", async (role) => {
    m.access.mockResolvedValue(role ? { ...access, role } : null); expect((await run(payload)).status).toBe(403); expect(action).not.toHaveBeenCalled();
  });
  it.each(["ADMIN", "SCHEDULER"])("preserves full booking authority for %s", async (role) => {
    m.access.mockResolvedValue({ ...access, role }); m.admin.mockResolvedValue(access.email);
    expect((await run(payload)).status).toBe(200); expect(action.mock.calls[0].at(-1)).toMatchObject({ actor: access.email, ownerOnly: false });
  });
  it.each(["actor", "role", "createdBy", "ownerOnly", "ignoreReservationIds", "ignoreMeetingIds"])("rejects client-selected authority or exclusions (%s)", async (field) => {
    expect((await run({ ...payload, [field]: field.startsWith("ignore") ? ["foreign"] : "spoofed" })).status).toBe(400); expect(action).not.toHaveBeenCalled();
  });
  it("preserves a service ownership denial", async () => {
    action.mockRejectedValue(new ServiceError("You can change only your own local bookings.", 403)); expect((await run(payload)).status).toBe(403);
  });
});
