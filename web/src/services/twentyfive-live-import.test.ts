import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TwentyFiveLiveReservation } from "@/integrations/twentyfive-live/types";

const mocks = vi.hoisted(() => ({ client: vi.fn(), transaction: vi.fn(), recordSync: vi.fn() }));
vi.mock("@/integrations/twentyfive-live", () => ({ getTwentyFiveLiveClient: mocks.client }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("./sync-runs", () => ({ recordSync: mocks.recordSync }));

import { importFrom25Live, importTwentyFiveLiveClient } from "./twentyfive-live-import";

const course = { id: "course-1", term: "2026FA", code: "COMP 790", section: "001", title: "Topics", classNumber: "01234", instructorName: null, expectedEnrollment: 20 };
const source: TwentyFiveLiveReservation = {
  reservation_id: "25live:2026FA:01234:SN014:0900:0950", event_name: "COMP 790 001 01234 2269",
  term_code: "2026FA", subject: "COMP", catalog_number: "790", section: "001", class_number: "01234",
  title: "Topics", expected_head_count: 20, space_id: 1,
  meeting_pattern: { days: "MW", start_time: "09:00", end_time: "09:50" },
  start_date: "2026-08-17", end_date: "2026-12-02", meeting_dates: ["2026-08-17", "2026-12-02"],
};

function testDatabase() {
  return {
    room: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({ id: "room-1", name: "SN014", building: null, capacity: 120, category: "Classroom" }) },
    course: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue(course),
      update: vi.fn().mockResolvedValue(course),
      deleteMany: vi.fn(),
    },
    meeting: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: "stable-meeting" }),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    courseSourceIdentity: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn(),
    },
    changeLog: { create: vi.fn(), createMany: vi.fn() },
    roomReservation: { findMany: vi.fn().mockResolvedValue([]), createMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  };
}

let db: ReturnType<typeof testDatabase>;
let records: TwentyFiveLiveReservation[];
beforeEach(() => {
  vi.clearAllMocks();
  mocks.recordSync.mockImplementation((_system: unknown, work: () => Promise<unknown>) => work());
  db = testDatabase();
  records = [source];
  mocks.client.mockReturnValue({
    mode: "file", listSpaces: async () => [{ space_id: 1, space_name: "SN014", max_capacity: 120 }],
    listReservations: async () => records,
  });
  mocks.transaction.mockImplementation(async (work: (transaction: typeof db) => Promise<unknown>) => work(db));
});

describe("25Live identity import boundary", () => {
  it("persists stable section identities and exact exported occurrences", async () => {
    await importFrom25Live();
    expect(db.course.create).toHaveBeenCalledWith({ data: expect.objectContaining({ term: "2026FA", classNumber: "01234" }) });
    expect(db.meeting.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      meetingDates: ["2026-08-17", "2026-12-02"], planStatus: "IN_25LIVE",
      live: expect.objectContaining({ roomName: "SN014", startMinute: 540 }),
    }) });
    expect(db.courseSourceIdentity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ externalId: "class:2026FA:01234", courseId: "course-1", classNumber: "01234" }),
    }));
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
  });

  it("updates an unambiguous moved meeting while keeping its original ID", async () => {
    db.course.findMany.mockResolvedValue([course]);
    const stored = {
      id: "stable-meeting", courseId: "course-1", externalId: "25live:01234:FB009:1000",
      roomId: "previous-room", room: { name: "FB009" }, source: "TWENTYFIVE_LIVE",
      days: ["MON", "WED"], startMinute: 600, endMinute: 650,
      startDate: new Date("2026-08-17T00:00:00Z"), endDate: new Date("2026-12-02T00:00:00Z"),
      meetingDates: [], excludedDates: [],
    };
    db.meeting.findMany.mockImplementation(async (query: { where: { courseId?: string } }) => query.where.courseId ? [stored] : []);
    const result = await importFrom25Live();
    expect(db.meeting.create).not.toHaveBeenCalled();
    expect(db.meeting.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "stable-meeting" }, data: expect.objectContaining({ roomId: "room-1", startMinute: 540 }),
    }));
    const aliases = db.courseSourceIdentity.upsert.mock.calls.map(([input]) => input.create.externalId);
    expect(aliases).toContain("reservation:2026FA:25live:01234:FB009:1000");
    expect(aliases).toContain("reservation:2026FA:25live:2026FA:01234:SN014:0900:0950");
    expect(result.updated).toEqual(["COMP 790-001"]);
  });

  it("lands a requested plan only from the identified 25Live snapshot, retaining exact dates", async () => {
    db.course.findMany.mockResolvedValue([course]);
    db.meeting.findFirst.mockResolvedValue({ id: "local-plan" });
    const stored = { id: "local-plan", externalId: source.reservation_id, roomId: "room-1", room: { name: "SN014" },
      source: "LOCAL", planStatus: "CHANGE_REQUESTED", days: ["MON", "WED"], startMinute: 540, endMinute: 590,
      startDate: new Date("2026-08-17"), endDate: new Date("2026-12-02"), meetingDates: [], excludedDates: [] };
    db.meeting.findMany.mockImplementation(async (query: { where: { courseId?: string } }) => query.where.courseId ? [stored] : []);
    const result = await importFrom25Live();
    expect(result.landed).toEqual(["COMP 790-001"]);
    expect(result.keptLocal).toEqual([]);
    expect(db.meeting.update).toHaveBeenCalledWith({ where: { id: "local-plan" }, data: expect.objectContaining({
      source: "TWENTYFIVE_LIVE", planStatus: "IN_25LIVE", meetingDates: source.meeting_dates,
    }) });
    expect(db.changeLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ field: "status", oldValue: "CHANGE_REQUESTED", newValue: "IN_25LIVE" }) });
  });

  it("links an unambiguous plan-only row while keeping its unsatisfied local plan", async () => {
    db.course.findMany.mockResolvedValue([{ ...course, title: "Local topic", expectedEnrollment: 41 }]);
    db.meeting.findFirst.mockResolvedValue({ id: "local-plan" });
    const stored = { id: "local-plan", externalId: null, roomId: "room-1", room: { name: "SN014" },
      source: "LOCAL", planStatus: "CONFIRMED", days: ["MON", "WED"], startMinute: 660, endMinute: 710,
      startDate: new Date("2026-08-17"), endDate: new Date("2026-12-02"), meetingDates: [], excludedDates: [] };
    db.meeting.findMany.mockImplementation(async (query: { where: { courseId?: string } }) => query.where.courseId ? [stored] : []);
    const result = await importFrom25Live();
    expect(result.matchedPlans).toEqual(["COMP 790-001"]);
    expect(result.keptLocal).toEqual(["COMP 790-001"]);
    expect(result.landed).toEqual([]);
    expect(db.meeting.create).not.toHaveBeenCalled();
    expect(db.meeting.update).toHaveBeenCalledWith({ where: { id: "local-plan" }, data: {
      externalId: source.reservation_id, live: expect.objectContaining({ startMinute: 540 }), lastSyncedAt: expect.any(Date),
    } });
    expect(db.course.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ title: "Local topic", expectedEnrollment: 41 }) }));
  });

  it("keeps every combined Class Number aligned to the same course", async () => {
    records = [{ ...source, combined_sections: [{ class_number: "01235", subject: "COMP", catalog_number: "790", section: "002" }] }];
    await importFrom25Live();
    expect(db.courseSourceIdentity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ externalId: "class:2026FA:01235", courseId: "course-1", section: "002" }),
    }));
  });

  it("rejects a legacy section collision instead of overwriting a different class", async () => {
    db.course.findMany.mockResolvedValue([{ ...course, classNumber: "09999" }]);
    await expect(importFrom25Live()).rejects.toThrow(/different Class Number/);
    expect(db.course.update).not.toHaveBeenCalled();
    expect(db.meeting.create).not.toHaveBeenCalled();
  });

  it("validates conflicting Class Number metadata before any import transaction", async () => {
    records = [source, { ...source, reservation_id: "other", section: "999" }];
    await expect(importFrom25Live()).rejects.toThrow(/conflicting section details/);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("preserves an administrator-confirmed building during later imports", async () => {
    db.room.findUnique.mockResolvedValue({ metadataOverrides: ["building"] });
    mocks.client.mockReturnValue({ mode: "file", listSpaces: async () => [{ space_id: 1, space_name: "SN014", building_name: "Source building", max_capacity: 120 }], listReservations: async () => records });
    await importFrom25Live();
    expect(db.room.upsert.mock.calls[0][0].update).toEqual({});
  });

  it("refreshes source building metadata when it has no manual override", async () => {
    db.room.findUnique.mockResolvedValue({ metadataOverrides: [] });
    mocks.client.mockReturnValue({ mode: "file", listSpaces: async () => [{ space_id: 1, space_name: "SN014", building_name: "Source building", max_capacity: 120 }], listReservations: async () => records });
    await importFrom25Live();
    expect(db.room.upsert.mock.calls[0][0].update).toEqual({ building: "Source building" });
  });
});


describe("annual CSV import isolation", () => {
  const supplied = () => ({ mode: "file" as const, listSpaces: async () => [{ space_id: 1, space_name: "SN014", max_capacity: 120 }], listReservations: async () => records, listEvents: async () => [] });
  it("uses its supplied CSV client without asking an environment adapter for data", async () => {
    mocks.client.mockImplementation(() => { throw new Error("Source API must not be read"); });
    const result = await importTwentyFiveLiveClient(supplied(), { overwrite:false,prune:false }, { calendarYear:2026 });
    expect(result.created).toEqual(["COMP 790-001"]);
    expect(mocks.client).not.toHaveBeenCalled();
    expect(db.meeting.deleteMany).not.toHaveBeenCalled();
  });
  it("persists department source, per-meeting row provenance and aliases without claiming a 25Live sync", async () => {
    records=[{...source,reservation_id:'department:2026FA:01234:SN014:0900:0950'}];
    const context={calendarYear:2026,sourceSystem:'DEPARTMENT_TABLE' as const,sourceSnapshot:{kind:'department_table' as const,filename:'department.csv',digest:'a'.repeat(64),importedAt:'2026-12-02T15:00:00.000Z',rowsByExternalId:{[records[0].reservation_id]:[2,4]}}};
    await importTwentyFiveLiveClient(supplied(),{overwrite:false,prune:false},context);
    expect(mocks.recordSync).toHaveBeenCalledWith('DEPARTMENT_TABLE',expect.any(Function),expect.any(Function));
    expect(db.meeting.create).toHaveBeenCalledWith({data:expect.objectContaining({source:'DEPARTMENT_TABLE',sourceImport:{kind:'department_table',filename:'department.csv',digest:'a'.repeat(64),importedAt:'2026-12-02T15:00:00.000Z',sourceRowNumbers:[2,4]}})});
    expect(db.courseSourceIdentity.upsert.mock.calls.every(([input])=>input.create.system==='DEPARTMENT_TABLE')).toBe(true);
    expect(db.meeting.create.mock.calls[0][0].data.planStatus).toBe("DRAFT");
    expect(db.meeting.create.mock.calls[0][0].data).not.toHaveProperty("live");
    expect(db.meeting.findMany).toHaveBeenLastCalledWith(expect.objectContaining({where:expect.objectContaining({source:'DEPARTMENT_TABLE'})}));
  });
  it("rejects a department import with missing source metadata or row mapping", async () => {
    await expect(importTwentyFiveLiveClient(supplied(),{}, {sourceSystem:'DEPARTMENT_TABLE'})).rejects.toThrow(/validated source provenance/u);
    expect(mocks.transaction).not.toHaveBeenCalled();
    await expect(importTwentyFiveLiveClient(supplied(),{}, {sourceSystem:'DEPARTMENT_TABLE',sourceSnapshot:{kind:'department_table',filename:'department.csv',digest:'a'.repeat(64),importedAt:'2026-12-02T15:00:00.000Z',rowsByExternalId:{}}})).rejects.toThrow(/row mapping is missing/u);
    expect(db.meeting.create).not.toHaveBeenCalled();
  });
  it("uses term-scoped identities across source formats and rejects a known combined alias instead of duplicating it", async () => {
    records=[{...source,class_number:'01235',section:'002',reservation_id:'department-secondary'}];
    const alias={system:'TWENTYFIVE_LIVE',externalId:'class:2026FA:01235',term:'2026FA',classNumber:'01235',courseId:'course-1',code:'COMP 790',section:'002'};
    db.courseSourceIdentity.findMany.mockResolvedValue([alias]);db.course.findMany.mockResolvedValue([course]);
    await expect(importTwentyFiveLiveClient(supplied(),{overwrite:false,prune:false},{calendarYear:2026,sourceSystem:'DEPARTMENT_TABLE',sourceSnapshot:{kind:'department_table',filename:'department.csv',digest:'a'.repeat(64),importedAt:'2026-12-02T15:00:00.000Z',rowsByExternalId:{'department-secondary':[2]}}})).rejects.toThrow(/different Class Number/u);
    expect(db.courseSourceIdentity.findMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({OR:expect.arrayContaining([{term:'2026FA',classNumber:{in:['01235']}}])})}));
    expect(db.course.create).not.toHaveBeenCalled();expect(db.meeting.create).not.toHaveBeenCalled();
  });
  it("keeps locally edited course title and enrollment as well as its meeting", async () => {
    db.course.findMany.mockResolvedValue([{...course,title:"Locally corrected topic",expectedEnrollment:41}]);
    db.meeting.findFirst.mockResolvedValue({id:"local"});
    db.meeting.findMany.mockImplementation(async (query: {where:{courseId?:string}}) => query.where.courseId ? [{id:"local",externalId:source.reservation_id,roomId:"room-1",source:"LOCAL",days:["MON","WED"],startMinute:540,endMinute:590,startDate:new Date("2026-08-17T00:00:00Z"),endDate:new Date("2026-12-02T00:00:00Z"),meetingDates:["2026-08-17","2026-12-02"],excludedDates:[]}] : []);
    const result=await importTwentyFiveLiveClient(supplied(), {overwrite:false,prune:false}, {calendarYear:2026});
    expect(db.course.update).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({title:"Locally corrected topic",expectedEnrollment:41})}));
    expect(db.meeting.update).toHaveBeenCalledOnce();
    expect(Object.keys(db.meeting.update.mock.calls[0][0].data).sort()).toEqual(["externalId", "lastSyncedAt", "live"]);
    expect(result.keptLocal).toEqual(["COMP 790-001"]);
  });
  it("retains the largest same-course enrollment across distinct meeting patterns", async () => {
    records=[{...source,expected_head_count:99},{...source,reservation_id:"second-pattern",expected_head_count:20,meeting_pattern:{days:"MW",start_time:"11:00",end_time:"11:50"}}];
    await importTwentyFiveLiveClient(supplied(), {overwrite:false,prune:false}, {calendarYear:2026});
    expect(db.course.update).toHaveBeenLastCalledWith({where:{id:"course-1"},data:{expectedEnrollment:99}});
  });
  it("scopes absence reports to this year's window and refreshes only observed booking IDs", async () => {
    await importTwentyFiveLiveClient(supplied(), {overwrite:false,prune:false}, {calendarYear:2026});
    expect(db.meeting.findMany).toHaveBeenLastCalledWith(expect.objectContaining({where:expect.objectContaining({startDate:{lt:new Date("2027-01-01T00:00:00Z")},endDate:{gte:new Date("2026-01-01T00:00:00Z")}})}));
    expect(db.roomReservation.findMany).toHaveBeenCalledWith({where:{source:"TWENTYFIVE_LIVE",startDate:{gte:new Date("2026-01-01T00:00:00Z"),lt:new Date("2027-01-01T00:00:00Z")}}});
    expect(db.roomReservation.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:{source:"TWENTYFIVE_LIVE",id:{in:[]}}}));
  });
  it("runs provenance inside the import transaction and rejects an audit failure", async () => {
    const audit=vi.fn(async (tx, result) => { expect(tx).toBe(db);expect(result.created).toHaveLength(1);throw new Error("Audit write unavailable"); });
    await expect(importTwentyFiveLiveClient(supplied(), {overwrite:false,prune:false}, {calendarYear:2026,onImported:audit})).rejects.toThrow("Audit write unavailable");
    expect(audit).toHaveBeenCalledOnce();
  });
});
