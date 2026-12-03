import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  room: { count: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  instructorProfile: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  assignmentHistory: { findMany: vi.fn(), upsert: vi.fn(), update: vi.fn() },
  course: { findMany: vi.fn(), update: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { changeSchedulingRecord, searchCourses, summarizeRooms } from "./scheduling-records";

beforeEach(() => { vi.clearAllMocks(); });

describe("scheduling records", () => {
  it("stores explicit advisory time windows while rejecting invalid or ranked windows", async () => {
    db.room.count.mockResolvedValue(0);
    const body = { kind: "instructor", name: "Alex Exampleton", preferredRoomIds: [], requiredFeatures: [], preferredTimeWindows: [{ days: ["FRI"], startMinute: 600, endMinute: 720 }] };
    await changeSchedulingRecord(body, "scheduler@unc.edu");
    expect(db.instructorProfile.create).toHaveBeenCalledWith({ data: expect.objectContaining({ preferredTimeWindows: body.preferredTimeWindows }) });
    await expect(changeSchedulingRecord({ ...body, preferredTimeWindows: [{ days: ["FRI"], startMinute: 700, endMinute: 600 }] })).rejects.toMatchObject({ status: 400 });
    await expect(changeSchedulingRecord({ ...body, preferredTimeWindows: [{ ...body.preferredTimeWindows[0], seniority: true }] })).rejects.toMatchObject({ status: 400 });
  });
  it("rejects unrecorded preference rooms before persisting a profile", async () => {
    db.room.count.mockResolvedValue(0);
    await expect(changeSchedulingRecord({ kind: "instructor", name: "Fictional instructor", preferredRoomIds: ["missing"], requiredFeatures: [] })).rejects.toMatchObject({ status: 400 });
    expect(db.instructorProfile.create).not.toHaveBeenCalled();
  });
  it("stores explicit preferences without inferring seniority", async () => {
    db.room.count.mockResolvedValue(1);
    await changeSchedulingRecord({ kind: "instructor", name: "Fictional instructor", email: "EXAMPLE@INVALID.EDU", preferredRoomIds: ["room-1"], preferredBuilding: "SN", requiredFeatures: ["Projector"] });
    expect(db.instructorProfile.create).toHaveBeenCalledWith({ data: expect.objectContaining({ email: "example@invalid.edu", preferredRoomIds: ["room-1"], requiredFeatures: ["Projector"] }) });
    await expect(changeSchedulingRecord({ kind: "instructor", name: "Fictional", preferredRoomIds: [], requiredFeatures: [], seniority: 99 })).rejects.toMatchObject({ status: 400 });
  });
  it("requires recorded instructor and room for history and preserves zero-prefixed Class Numbers", async () => {
    db.instructorProfile.findUnique.mockResolvedValue({ id: "teacher" });
    db.room.findUnique.mockResolvedValue({ id: "room-1" });
    const fact = { kind: "history", instructorId: "teacher", roomId: "room-1", term: "2026FA", classNumber: "00123", courseLabel: "COMP 790 topic", preferenceSatisfied: false };
    await changeSchedulingRecord(fact);
    expect(db.assignmentHistory.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { instructorId_term_identityKey: { instructorId: "teacher", term: "2026FA", identityKey: "class:00123" } }, create: expect.objectContaining({ classNumber: "00123", preferenceSatisfied: false }) }));
    await changeSchedulingRecord({ ...fact, preferenceSatisfied: true });
    expect(db.assignmentHistory.upsert.mock.calls[1][0].where).toEqual(db.assignmentHistory.upsert.mock.calls[0][0].where);
    db.instructorProfile.findUnique.mockResolvedValue(null);
    await expect(changeSchedulingRecord(fact)).rejects.toMatchObject({ status: 400 });
    expect(db.assignmentHistory.upsert).toHaveBeenCalledTimes(2);
  });
  it("separates missing inventory observations from measured room performance", () => {
    const stats = summarizeRooms([
      { id: "a", name: "SN011", building: "SN", capacity: 40, category: "Classroom", features: [], location: null },
      { id: "b", name: "SN012", building: "SN", capacity: 60, category: "Classroom", features: ["Projector"], location: "First floor" },
    ]);
    expect(stats.buildings).toEqual([{ building: "Sitterson Hall", rooms: 2, classrooms: 2, recordedSeats: 100, minSeats: 40, maxSeats: 60, missingFeatures: 1, missingLocation: 1 }]);
    expect(summarizeRooms([]).buildings).toEqual([]);
    expect(stats.note).toContain("verified observations");
    expect(summarizeRooms([{ ...stats.rooms[0], building: "SN" }, { ...stats.rooms[1], building: "Sitterson Hall" }]).buildings).toHaveLength(1);
  });
  it("searches aliases by Class Number with a term boundary", async () => {
    db.course.findMany.mockResolvedValue([]);
    const result = await searchCourses("00123", "2026FA");
    const filter = db.course.findMany.mock.calls[0][0];
    expect(filter.where.term).toBe("2026FA");
    expect(filter.where.OR).toContainEqual({ classNumber: "00123" });
    expect(JSON.stringify(filter.where)).not.toContain("contains");
    expect(filter.where.OR).toContainEqual(expect.objectContaining({ sourceIdentities: expect.any(Object) }));
    expect(result).toMatchObject({ query: "00123", term: "2026FA", courses: [], total: 0 });
  });
  it("returns bounded department table provenance through the manual Agent search path", async () => {
    const sourceImport={kind:'department_table',filename:'department.csv',digest:'a'.repeat(64),sourceRowNumbers:[2,4],importedAt:'2026-12-02T15:00:00Z',rawRows:'must not reach Agent'};
    db.course.findMany.mockResolvedValue([{id:'course',term:'2026FA',classNumber:'00123',code:'COMP 790',section:'901',title:'Fictional topic',instructor:null,instructorName:null,instructorId:null,expectedEnrollment:20,sourceIdentities:[],meetings:[{room:null,days:['MON'],startMinute:540,endMinute:590,startDate:new Date('2026-11-02'),endDate:new Date('2026-11-02'),source:'DEPARTMENT_TABLE',meetingDates:['2026-11-02'],sourceImport}]}]);
    const result=await searchCourses('00123','2026FA');
    expect(result.courses[0].meetings[0]).toMatchObject({source:'DEPARTMENT_TABLE',sourceImport:{kind:'department_table',filename:'department.csv',sourceRowNumbers:[2,4]}});
    expect(JSON.stringify(result)).not.toContain('must not reach Agent');
  });
  it("recognizes compact course code and explicit section without merging sections", async () => {
    db.course.findMany.mockResolvedValue([]);
    await searchCourses("COMP790.002");
    expect(db.course.findMany.mock.calls[0][0].where.OR).toContainEqual({ code: { equals: "COMP 790", mode: "insensitive" }, section: "002" });
  });
  it("validates search length and term before database access", async () => {
    await expect(searchCourses(" ")).rejects.toMatchObject({ status: 400 });
    await expect(searchCourses("COMP", "fall")).rejects.toMatchObject({ status: 400 });
    expect(db.course.findMany).not.toHaveBeenCalled();
  });
});

describe("confirmed affiliation and teaching evidence", () => {
  const actor = "scheduler@unc.edu";
  const now = new Date("2026-11-26T15:00:00Z");
  const profile = { kind: "instructor", id: "teacher", name: "Fictional instructor", preferredRoomIds: [], requiredFeatures: [] };
  const history = { kind: "history", instructorId: "teacher", roomId: "room-1", term: "2026SP", classNumber: "00123", courseLabel: "Systems course", preferenceSatisfied: null };
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(now);
    db.room.count.mockResolvedValue(0);
    db.instructorProfile.findUnique.mockResolvedValue({ id: "teacher" });
    db.room.findUnique.mockResolvedValue({ id: "room-1" });
  });
  afterEach(() => { vi.useRealTimers(); });

  it("records a confirmed start date with its source, server actor and server timestamp", async () => {
    await changeSchedulingRecord({ ...profile, uncStartDate: "2020-07-01", affiliationSource: " Department appointment record ", confirmAffiliation: true }, actor);
    expect(db.instructorProfile.update).toHaveBeenCalledWith({ where: { id: "teacher" }, data: expect.objectContaining({
      uncStartDate: new Date("2020-07-01T00:00:00Z"), affiliationSource: "Department appointment record", affiliationConfirmedBy: actor, affiliationConfirmedAt: now,
    }) });
    expect(db.instructorProfile.update.mock.calls[0][0].data).not.toHaveProperty("confirmAffiliation");
  });

  it.each([
    { source: "Appointment record", date: "2020-07-01", actor: undefined },
    { source: " ", date: "2020-07-01", actor },
    { source: "Appointment record", date: null, actor },
  ])("requires source, date and scheduler before confirming affiliation: %j", async (change) => {
    await expect(changeSchedulingRecord({ ...profile, uncStartDate: change.date, affiliationSource: change.source, confirmAffiliation: true }, change.actor)).rejects.toMatchObject({ status: 400 });
    expect(db.instructorProfile.update).not.toHaveBeenCalled();
    expect(db.instructorProfile.create).not.toHaveBeenCalled();
  });

  it.each(["2026-02-30", "2026-13-01", "2026-11-27", "2020-07-01T00:00:00Z"])("rejects invalid or future UNC start dates: %s", async (uncStartDate) => {
    await expect(changeSchedulingRecord({ ...profile, uncStartDate, affiliationSource: "Appointment record", confirmAffiliation: true }, actor)).rejects.toMatchObject({ status: 400 });
    expect(db.room.count).not.toHaveBeenCalled();
    expect(db.instructorProfile.update).not.toHaveBeenCalled();
  });

  it("clears confirmation when affiliation changes and preserves it when untouched", async () => {
    await changeSchedulingRecord({ ...profile, uncStartDate: "2021-07-01", affiliationSource: "Correction awaiting confirmation" }, actor);
    expect(db.instructorProfile.update.mock.calls[0][0].data).toMatchObject({
      uncStartDate: new Date("2021-07-01T00:00:00Z"), affiliationSource: "Correction awaiting confirmation", affiliationConfirmedBy: null, affiliationConfirmedAt: null,
    });
    await changeSchedulingRecord(profile, actor);
    const unchanged = db.instructorProfile.update.mock.calls[1][0].data;
    for (const field of ["uncStartDate", "affiliationSource", "affiliationConfirmedAt", "affiliationConfirmedBy"]) expect(unchanged).not.toHaveProperty(field);
  });

  it.each([
    { affiliationConfirmedBy: "spoofed@unc.edu" }, { affiliationConfirmedAt: "2000-01-01" }, { actorEmail: "spoofed@unc.edu" }, { firstSignedInAt: "2000-01-01" },
  ])("strictly rejects client-supplied affiliation identity or confirmation fields: %j", async (spoof) => {
    await expect(changeSchedulingRecord({ ...profile, ...spoof }, actor)).rejects.toMatchObject({ status: 400 });
    expect(db.room.count).not.toHaveBeenCalled();
    expect(db.instructorProfile.update).not.toHaveBeenCalled();
  });

  it("records verified history with normalized identity and server-generated provenance", async () => {
    await changeSchedulingRecord({ ...history, courseCode: " comp211 ", courseTopic: " Systems fundamentals ", evidenceSource: " Approved department roster ", verified: true }, actor);
    const saved = db.assignmentHistory.upsert.mock.calls[0][0];
    expect(saved.where).toEqual({ instructorId_term_identityKey: { instructorId: "teacher", term: "2026SP", identityKey: "class:00123" } });
    expect(saved.create).toMatchObject({ courseCode: "COMP 211", courseTopic: "Systems fundamentals", classNumber: "00123", evidenceSource: "Approved department roster", verified: true, verifiedBy: actor, verifiedAt: now, recordedAt: now });
    expect(saved.update).toEqual(saved.create);
  });

  it("keeps different special topics separate without a Class Number even under the same generic label", async () => {
    const shared = { ...history, classNumber: null, courseLabel: "COMP 79", courseCode: "COMP79", evidenceSource: "Approved roster", verified: true };
    await changeSchedulingRecord({ ...shared, courseTopic: "Natural Language Processing" }, actor);
    await changeSchedulingRecord({ ...shared, courseTopic: "Computer Vision" }, actor);
    const [nlp, vision] = db.assignmentHistory.upsert.mock.calls.map(([query]) => query);
    expect(nlp.where.instructorId_term_identityKey).toMatchObject({ instructorId: "teacher", term: "2026SP" });
    expect(nlp.where.instructorId_term_identityKey.identityKey).not.toBe(vision.where.instructorId_term_identityKey.identityKey);
    await changeSchedulingRecord({ ...shared, courseCode: " comp 79 ", courseTopic: " natural  language processing " }, actor);
    expect(db.assignmentHistory.upsert.mock.calls[2][0].where).toEqual(nlp.where);
  });

  it("uses explicit course identity before a generic label and retains the legacy label fallback", async () => {
    await changeSchedulingRecord({ ...history, classNumber: null, courseLabel: "Systems", courseCode: "COMP 211" }, actor);
    await changeSchedulingRecord({ ...history, classNumber: null, courseLabel: "Systems", courseCode: "COMP 301" }, actor);
    const explicit = db.assignmentHistory.upsert.mock.calls;
    expect(explicit[0][0].where).not.toEqual(explicit[1][0].where);
    await changeSchedulingRecord({ ...history, classNumber: null, courseLabel: " Legacy   systems label " }, actor);
    expect(db.assignmentHistory.upsert.mock.calls[2][0].where.instructorId_term_identityKey.identityKey).toBe("course:legacy systems label");
  });

  it.each([
    { courseCode: "COMP 211", evidenceSource: "Department roster", actor: undefined },
    { courseCode: null, evidenceSource: "Department roster", actor },
    { courseCode: "COMP 211", evidenceSource: " ", actor },
  ])("requires a course identity, source and scheduler before verifying history: %j", async (change) => {
    await expect(changeSchedulingRecord({ ...history, courseCode: change.courseCode, evidenceSource: change.evidenceSource, verified: true }, change.actor)).rejects.toMatchObject({ status: 400 });
    expect(db.assignmentHistory.upsert).not.toHaveBeenCalled();
    expect(db.assignmentHistory.update).not.toHaveBeenCalled();
  });

  it.each([
    { verifiedBy: "spoofed@unc.edu" }, { verifiedAt: "2000-01-01" }, { recordedAt: "2000-01-01" }, { actorEmail: "spoofed@unc.edu" },
  ])("strictly rejects client-supplied history actor and timestamps: %j", async (spoof) => {
    await expect(changeSchedulingRecord({ ...history, ...spoof }, actor)).rejects.toMatchObject({ status: 400 });
    expect(db.instructorProfile.findUnique).not.toHaveBeenCalled();
    expect(db.assignmentHistory.upsert).not.toHaveBeenCalled();
  });

  it("leaves unconfirmed history without a verification actor or date", async () => {
    await changeSchedulingRecord({ ...history, courseCode: "COMP 211", evidenceSource: "Unconfirmed worksheet" }, actor);
    expect(db.assignmentHistory.upsert.mock.calls[0][0].create).toMatchObject({ verified: false, verifiedBy: null, verifiedAt: null, recordedAt: now });
    db.room.findUnique.mockResolvedValue(null);
    await expect(changeSchedulingRecord({ ...history, id: "history-1" }, actor)).rejects.toMatchObject({ status: 400 });
    expect(db.assignmentHistory.update).not.toHaveBeenCalled();
  });
});
