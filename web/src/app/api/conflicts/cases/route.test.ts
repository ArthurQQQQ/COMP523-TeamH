import type { RoomConflictCase } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateAvailabilitySnapshot, type AvailabilitySnapshot, type RoomAvailabilityQuery } from "@/lib/room-availability";

const mocks = vi.hoisted(() => ({
  access: vi.fn(), availability: vi.fn(), courseConflicts: vi.fn(), roomOptions: vi.fn(),
  findMany: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), createMany: vi.fn(), updateMany: vi.fn(),
}));
vi.mock("@/auth", () => ({ requireWorkspaceAccess: mocks.access }));
vi.mock("@/lib/prisma", () => ({ prisma: { roomConflictCase: {
  findMany: mocks.findMany, findUnique: mocks.findUnique, findUniqueOrThrow: mocks.findUniqueOrThrow,
  createMany: mocks.createMany, updateMany: mocks.updateMany,
} } }));
vi.mock("@/services/room-availability", () => ({ queryRoomAvailability: mocks.availability }));
vi.mock("@/services/agent-catalog", () => ({ reviewCourseConflicts: mocks.courseConflicts }));
vi.mock("@/services/course-conflict-options", () => ({ getCourseConflictOptions: mocks.roomOptions }));
import { GET, PATCH, POST } from "./route";

const url = "http://localhost/api/conflicts/cases";
const owner = "faculty@localhost.invalid";
const room = { kind: "room", room: "SN011", date: "2031-04-08", startMinute: 540, endMinute: 600, requireLive: false, requestedOutcome: "ALTERNATIVES" };
const submissionKey = "8cd5a101-8532-4930-8b88-689ac36f8ca7";
const now = new Date("2031-04-08T12:00:00Z");
const occupied: AvailabilitySnapshot = {
  version: 1, name: "Test snapshot", method: "browser_observation", sourceUrl: null,
  capturedAt: now.toISOString(), timezone: "America/New_York",
  scope: { from: room.date, to: room.date, startMinute: 480, endMinute: 1080, includesRequested: null, complete: false },
  rooms: [{ name: "SN011", sourceName: "Test room", sourceSpaceId: "INTERNAL_SPACE_ID", capacity: 20 }],
  occurrences: [{ id: "INTERNAL_EVENT_ID", room: "SN011", date: room.date, startMinute: 570, endMinute: 630, eventStartMinute: 575,
    eventEndMinute: 625, label: "INTERNAL_EVENT_TITLE", visibility: "visible", status: "INTERNAL_EVENT_STATUS", reference: "INTERNAL_EVENT_LINK" }],
};

function mutation(method: "POST" | "PATCH", body: unknown, type = "application/json") {
  return new Request(url, { method, body: JSON.stringify(body), headers: { "content-type": type } });
}
function assume(role: "VIEWER" | "FACULTY" | "SCHEDULER" | "ADMIN", email = owner) {
  mocks.access.mockResolvedValue({ role, email });
}

let rows: RoomConflictCase[];
beforeEach(() => {
  vi.resetAllMocks();
  rows = [];
  assume("FACULTY");
  mocks.availability.mockImplementation(async (query: RoomAvailabilityQuery) => evaluateAvailabilitySnapshot(query, occupied, { now }));
  const lookup = ({ where }: { where: { id?: string; requestedBy_submissionKey?: { requestedBy: string; submissionKey: string } } }) => {
    if (where.id) return rows.find((row) => row.id === where.id) ?? null;
    return rows.find((row) => row.requestedBy === where.requestedBy_submissionKey?.requestedBy && row.submissionKey === where.requestedBy_submissionKey?.submissionKey) ?? null;
  };
  mocks.findUnique.mockImplementation(lookup);
  mocks.findUniqueOrThrow.mockImplementation(lookup);
  mocks.createMany.mockImplementation(({ data }: { data: [RoomConflictCase] }) => {
    const [row] = data;
    if (rows.some((existing) => existing.requestedBy === row.requestedBy && existing.submissionKey === row.submissionKey)) return { count: 0 };
    rows.push({ ...row, id: `case-${rows.length + 1}`, status: "OPEN", createdAt: now, resolvedAt: null, resolvedBy: null, resolutionNote: null });
    return { count: 1 };
  });
  mocks.findMany.mockImplementation(({ where }: { where: Partial<RoomConflictCase> }) => rows.filter((row) =>
    Object.entries(where).every(([key, value]) => row[key as keyof RoomConflictCase] === value)));
  mocks.updateMany.mockImplementation(({ where, data }: { where: Partial<RoomConflictCase>; data: Partial<RoomConflictCase> }) => {
    const row = rows.find((entry) => entry.id === where.id && entry.status === where.status);
    if (!row) return { count: 0 };
    Object.assign(row, { ...data, resolutionNote: data.resolutionNote ?? null });
    return { count: 1 };
  });
});

describe("faculty-to-staff scheduling cases", () => {
  it("builds a short verified overlap report without source details, and preserves only the explicitly supplied note", async () => {
    const preview = await POST(mutation("POST", { mode: "preview", subject: room }));
    expect(preview.status).toBe(200);
    const { report, previewToken } = await preview.json();
    expect(report).toEqual({
      subject: "SN011 · 2031-04-08 · 9:00 AM–10:00 AM ET",
      issue: "25Live records an occupied interval overlapping 9:30 AM–10:00 AM in the loaded snapshot.",
      requestedAction: "Keep the requested time and check another room.",
    });
    expect(mocks.createMany).not.toHaveBeenCalled();
    const note = "  Need ten seats.\nProjector preferred.  ";
    const result = await POST(mutation("POST", { mode: "submit", subject: room, submissionKey, previewToken, note }));
    expect(result.status).toBe(201);
    expect(await result.json()).toMatchObject({ id: "case-1", status: "OPEN", report: { ...report, note: "Need ten seats. Projector preferred." }, reused: false });
    expect(JSON.stringify(rows)).not.toMatch(/INTERNAL_/u);
    expect(rows[0]).toMatchObject({ requestedBy: owner, meetingId: null, preferredRoomId: null });
  });

  it("uses unverifiable availability as a request to check, rather than claiming a conflict", async () => {
    const subject = { ...room, requireLive: true };
    const result = await POST(mutation("POST", { mode: "preview", subject }));
    expect(await result.json()).toMatchObject({ report: { issue: "Current availability could not be verified from the available source.", requestedAction: "Verify current room availability for the requested time." } });
  });

  it("requires a refreshed preview when the source facts change before submission", async () => {
    const preview = await POST(mutation("POST", { mode: "preview", subject: room }));
    const { previewToken } = await preview.json();
    mocks.availability.mockImplementation(async (query: RoomAvailabilityQuery) => evaluateAvailabilitySnapshot(query, null, { now }));
    const result = await POST(mutation("POST", { mode: "submit", subject: room, submissionKey, previewToken }));
    expect(result.status).toBe(409);
    expect(mocks.createMany).not.toHaveBeenCalled();
  });

  it("cannot reuse another account's preview token even for the same request", async () => {
    const preview = await POST(mutation("POST", { mode: "preview", subject: room }));
    const { previewToken } = await preview.json();
    assume("FACULTY", "another-faculty@localhost.invalid");
    const result = await POST(mutation("POST", { mode: "submit", subject: room, submissionKey, previewToken }));
    expect(result.status).toBe(409);
    expect(mocks.createMany).not.toHaveBeenCalled();
  });

  it("de-duplicates concurrent retries and does not overwrite the original report", async () => {
    const preview = await POST(mutation("POST", { mode: "preview", subject: room }));
    const { previewToken } = await preview.json();
    const payload = { mode: "submit", subject: room, submissionKey, previewToken };
    const [first, duplicate] = await Promise.all([POST(mutation("POST", payload)), POST(mutation("POST", payload))]);
    expect([first.status, duplicate.status].sort()).toEqual([200, 201]);
    expect(rows).toHaveLength(1);
    expect(await duplicate.json()).toMatchObject({ id: "case-1" });
    const modified = await POST(mutation("POST", { ...payload, note: "Different report" }));
    expect(modified.status).toBe(409);
    expect(rows[0].note).toBeUndefined();
  });

  it("never accepts a supplied transcript, policy decision, author, or URL as report evidence", async () => {
    expect((await POST(mutation("POST", { mode: "submit", subject: room, submissionKey }))).status).toBe(400);
    for (const fields of [{ report: "prepared report" }, { createdBy: "staff@localhost.invalid" }, { turns: ["chat"] }, { note: "c".repeat(241) }]) {
      expect((await POST(mutation("POST", { mode: "preview", subject: room, ...fields }))).status).toBe(400);
    }
    expect((await POST(mutation("POST", { mode: "preview", subject: { ...room, link: "a source link" } }))).status).toBe(400);
    expect((await POST(mutation("POST", { mode: "preview", subject: room }, "text/plain"))).status).toBe(415);
    expect(mocks.availability).not.toHaveBeenCalled();
  });

  it("scopes faculty to their own cases and keeps staff resolution details private", async () => {
    const preview = await POST(mutation("POST", { mode: "preview", subject: room }));
    const { previewToken } = await preview.json();
    await POST(mutation("POST", { mode: "submit", submissionKey, subject: room, previewToken }));
    assume("FACULTY", "another-faculty@localhost.invalid");
    expect(await (await GET(new Request(url))).json()).toEqual({ cases: [] });
    expect((await GET(new Request(`${url}?meetingId=meeting`))).status).toBe(403);
    expect((await PATCH(mutation("PATCH", { id: "case-1", status: "RESOLVED" }))).status).toBe(403);

    assume("SCHEDULER", "scheduler@localhost.invalid");
    expect(await (await GET(new Request(url))).json()).toMatchObject({ cases: [{ requestedBy: owner, status: "OPEN" }] });
    const resolution = await PATCH(mutation("PATCH", { id: "case-1", status: "RESOLVED", resolutionNote: "Private staff rationale" }));
    expect(await resolution.json()).toMatchObject({ status: "RESOLVED" });
    expect(await (await GET(new Request(url))).json()).toMatchObject({ cases: [{ resolutionNote: "Private staff rationale" }] });

    assume("FACULTY");
    const own = await (await GET(new Request(url))).json();
    expect(own).toMatchObject({ cases: [{ id: "case-1", status: "RESOLVED" }] });
    expect(JSON.stringify(own)).not.toMatch(/requestedBy|resolutionNote|Private staff rationale/u);
    assume("VIEWER");
    expect((await GET(new Request(url))).status).toBe(403);
    expect((await POST(mutation("POST", { mode: "preview", subject: room }))).status).toBe(403);
  });

  it("validates the course and preferred alternative, and links open reports to their affected meeting", async () => {
    mocks.roomOptions.mockResolvedValue({
      course: { code: "COMP 301", section: "001", term: "2031SP" },
      original: { roomName: "SN011", meetingId: "course-meeting", startMinute: 540, endMinute: 600 },
      overlapDates: [room.date], alternatives: [{ roomName: "SN014", roomId: "alternative-room" }],
    });
    const subject = { kind: "course", courseId: "selected-course", preferredRoomId: "alternative-room" };
    expect((await POST(mutation("POST", { mode: "preview", subject: { ...subject, preferredRoomId: "unverified-room" } }))).status).toBe(409);
    const preview = await POST(mutation("POST", { mode: "preview", subject }));
    const { previewToken } = await preview.json();
    const result = await POST(mutation("POST", { mode: "submit", subject, submissionKey, previewToken }));
    expect(await result.json()).toMatchObject({ report: { issue: "Recorded room overlap on 1 meeting date.", requestedAction: "Keep class times and verify SN014 as a replacement." } });
    expect(mocks.courseConflicts).toHaveBeenCalledWith(["selected-course"]);
    assume("ADMIN");
    const filtered = new Request(`${url}?meetingId=course-meeting`);
    expect(await (await GET(filtered)).json()).toMatchObject({ cases: [{ meetingId: "course-meeting", preferredRoomId: "alternative-room", term: "2031SP", date: room.date }] });
    expect(await (await GET(new Request(`${url}?meetingId=unrelated`))).json()).toEqual({ cases: [] });
    await PATCH(mutation("PATCH", { id: "case-1", status: "RESOLVED" }));
    expect(await (await GET(filtered)).json()).toEqual({ cases: [] });
  });
});
