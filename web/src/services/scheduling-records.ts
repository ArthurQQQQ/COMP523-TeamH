import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { RoomRecord, RoomStatistics, CourseSearchResult } from "@/lib/scheduling-records";
import { normalizeRoomName, toDateString } from "@/lib/scheduling";
import { ServiceError } from "./errors";
import { departmentTableProvenance } from "@/lib/source-provenance";
import { PreferredTimeWindows } from "@/lib/instructor-time-preferences";

const text = z.string().trim().min(1).max(160);
const optionalText = z.string().trim().max(500).nullable().optional();
const list = z.array(text).max(50).refine((items) => new Set(items).size === items.length, "Remove duplicate entries.");
const recordedDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((date) => {
  const value = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === date && date <= new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
}, "Use a valid date that is not in the future.");
export const RecordChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("instructor"), id: text.optional(), name: text, email: z.string().email().nullable().optional(), preferredRoomIds: list, preferredBuilding: optionalText, preferredTimeWindows: PreferredTimeWindows.optional(), requiredFeatures: list, notes: z.string().trim().max(2000).nullable().optional(), uncStartDate: recordedDate.nullable().optional(), affiliationSource: optionalText, confirmAffiliation: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal("room"), id: text, building: optionalText, location: optionalText, capacity: z.number().int().min(0).max(10000), features: list }).strict(),
  z.object({ kind: z.literal("link-instructor"), courseId: text, instructorId: text.nullable() }).strict(),
  z.object({ kind: z.literal("history"), id: text.optional(), instructorId: text, roomId: text, term: z.string().regex(/^\d{4}(SP|SU|FA)$/), classNumber: z.string().regex(/^\d{1,10}$/).nullable().optional(), courseLabel: text, preferenceSatisfied: z.boolean().nullable(), courseCode: text.nullable().optional(), courseTopic: text.nullable().optional(), evidenceSource: optionalText, verified: z.boolean().optional() }).strict(),
]);

export async function schedulingRecords() {
  const [instructors, rooms, history] = await Promise.all([
    prisma.instructorProfile.findMany({ orderBy: { name: "asc" } }),
    prisma.room.findMany({ orderBy: { name: "asc" } }),
    prisma.assignmentHistory.findMany({ include: { instructor: true, room: true }, orderBy: { recordedAt: "desc" }, take: 200 }),
  ]);
  return { instructors, rooms, history };
}

export async function changeSchedulingRecord(input: unknown, actorEmail?: string) {
  const parsed = RecordChange.safeParse(input);
  if (!parsed.success) throw new ServiceError(parsed.error.issues.map((issue) => issue.message).join(" "), 400);
  const body = parsed.data;
  if (body.kind === "instructor") {
    const rooms = await prisma.room.count({ where: { id: { in: body.preferredRoomIds } } });
    if (rooms !== body.preferredRoomIds.length) throw new ServiceError("Choose recorded rooms for preferences.", 400);
    const { kind: _, id, confirmAffiliation, uncStartDate, affiliationSource, ...data } = body;
    void _;
    if (confirmAffiliation && (!actorEmail || !uncStartDate || !affiliationSource?.trim())) throw new ServiceError("A confirmed UNC start date needs an evidence source and the signed-in scheduler.", 400);
    const normalized = { ...data, email: data.email?.toLowerCase() || null, preferredBuilding: data.preferredBuilding || null, notes: data.notes || null,
      ...(uncStartDate !== undefined || affiliationSource !== undefined || confirmAffiliation !== undefined ? {
        uncStartDate: uncStartDate ? new Date(`${uncStartDate}T00:00:00Z`) : null, affiliationSource: affiliationSource || null,
        affiliationConfirmedAt: confirmAffiliation ? new Date() : null, affiliationConfirmedBy: confirmAffiliation ? actorEmail : null,
      } : {}),
    };
    return id ? prisma.instructorProfile.update({ where: { id }, data: normalized }) : prisma.instructorProfile.create({ data: normalized });
  }
  if (body.kind === "room") {
    const { kind: _, id, ...data } = body;
    void _;
    return prisma.room.update({ where: { id }, data: { ...data, building: data.building || null, location: data.location || null, metadataOverrides: ["capacity", "building", "location", "features"] } });
  }
  if (!(await prisma.instructorProfile.findUnique({ where: { id: body.instructorId ?? "" } })) && body.instructorId !== null) {
    throw new ServiceError("Choose a recorded instructor.", 400);
  }
  if (body.kind === "link-instructor") {
    return prisma.course.update({ where: { id: body.courseId }, data: { instructorId: body.instructorId } });
  }
  if (!(await prisma.room.findUnique({ where: { id: body.roomId } }))) throw new ServiceError("Choose a recorded room.", 400);
  const { kind: _, id, ...data } = body;
  void _;
  const courseCode = data.courseCode?.normalize("NFKC").trim().toUpperCase().replace(/^([A-Z]+)\s*(\d)/, "$1 $2") || null;
  const topicKey = (data.courseTopic ?? "").normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-US");
  const identityKey = data.classNumber ? `class:${data.classNumber}` : courseCode
    ? `course:${JSON.stringify([courseCode.replace(/\s+/gu, ""), topicKey])}`
    : `course:${data.courseLabel.toLowerCase().replace(/\s+/g, " ")}`;
  if (data.verified && (!actorEmail || !data.courseCode?.trim() || !data.evidenceSource?.trim())) throw new ServiceError("Verified teaching history needs a course code, evidence source and the signed-in scheduler.", 400);
  const record = { ...data, identityKey, recordedAt: new Date(),
    courseCode,
    courseTopic: data.courseTopic?.trim() || null, evidenceSource: data.evidenceSource || null,
    verified: Boolean(data.verified), verifiedBy: data.verified ? actorEmail : null, verifiedAt: data.verified ? new Date() : null,
  };
  if (id) return prisma.assignmentHistory.update({ where: { id }, data: record });
  return prisma.assignmentHistory.upsert({
    where: { instructorId_term_identityKey: { instructorId: data.instructorId, term: data.term, identityKey } },
    create: record, update: record,
  });
}

export function summarizeRooms(rooms: RoomRecord[], generatedAt = new Date().toISOString()): RoomStatistics {
  const groups = new Map<string, RoomRecord[]>();
  for (const room of rooms) {
    const rawBuilding = room.building || (room.name.startsWith("FB") ? "FB" : room.name.startsWith("SN") ? "SN" : "Unrecorded building");
    const key = normalizeRoomName(rawBuilding);
    const building = ["FB", "BROOKS", "BROOKSBUILDING", "FREDBROOKS", "FREDBROOKSBUILDING"].includes(key) ? "Brooks Building" : ["SN", "SITTERSON", "SITTERSONHALL"].includes(key) ? "Sitterson Hall" : rawBuilding;
    groups.set(building, [...(groups.get(building) ?? []), room]);
  }
  return {
    generatedAt, totalRooms: rooms.length, rooms,
    buildings: [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([building, rows]) => ({
      building, rooms: rows.length, classrooms: rows.filter((room) => room.category === "Classroom").length,
      recordedSeats: rows.reduce((sum, room) => sum + room.capacity, 0), minSeats: Math.min(...rows.map((room) => room.capacity)), maxSeats: Math.max(...rows.map((room) => room.capacity)),
      missingFeatures: rows.filter((room) => !room.features.length).length, missingLocation: rows.filter((room) => !room.location).length,
    })),
    note: "Capacities and features are recorded inventory. Empty features and locations mean unrecorded. Usage and room performance require dated occupancy and verified observations.",
  };
}

export async function roomStatistics(): Promise<RoomStatistics> {
  return summarizeRooms(await prisma.room.findMany({ orderBy: { name: "asc" } }));
}

export async function searchCourses(query: string, term?: string): Promise<CourseSearchResult> {
  const q = query.trim();
  if (!q || q.length > 200 || (term && !/^\d{4}(SP|SU|FA|S1|S2)$/.test(term))) throw new ServiceError("Enter a course code, topic or Class Number, with an optional term such as 2026FA.", 400);
  const identity = /^([a-z]{2,8})\s*(\d{1,4}[a-z]?)(?:[.\-\s]+(\d{1,4}))?$/i.exec(q);
  const codeVariants = identity ? [`${identity[1].toUpperCase()} ${identity[2].toUpperCase()}`, `${identity[1].toUpperCase()}${identity[2].toUpperCase()}`] : [];
  const codeFilters = codeVariants.map((code) => ({ code: { equals: code, mode: "insensitive" as const }, ...(identity?.[3] ? { section: identity[3] } : {}) }));
  const numeric = /^\d+$/.test(q);
  const identityFilters = numeric ? [{ classNumber: q }] : codeFilters;
  const filters = identityFilters.length ? identityFilters : [{ code: { contains: q, mode: "insensitive" as const } }, { title: { contains: q, mode: "insensitive" as const } }];
  const rows = await prisma.course.findMany({
    where: { ...(term ? { term } : {}), OR: [
      ...filters,
      { sourceIdentities: { some: { OR: identityFilters.length ? identityFilters : [{ code: { contains: q, mode: "insensitive" } }] } } },
    ] }, include: { meetings: { include: { room: true } }, sourceIdentities: true, instructor: true }, orderBy: [{ term: "desc" }, { code: "asc" }, { section: "asc" }], take: 101,
  });
  return { query: q, term: term ?? null, total: rows.length, truncated: rows.length > 100, courses: rows.slice(0, 100).map((course) => ({
    id: course.id, term: course.term, classNumber: course.classNumber, code: course.code, section: course.section, title: course.title,
    instructor: course.instructor?.name ?? course.instructorName, instructorId: course.instructorId, enrollment: course.expectedEnrollment,
    aliases: course.sourceIdentities.map((alias) => ({ term: alias.term, classNumber: alias.classNumber, code: alias.code, section: alias.section, source: alias.system })),
    meetings: course.meetings.map((meeting) => {
      const sourceImport = departmentTableProvenance(meeting.sourceImport);
      return { room: meeting.room?.name ?? null, days: meeting.days, startMinute: meeting.startMinute, endMinute: meeting.endMinute,
        from: toDateString(meeting.startDate), to: toDateString(meeting.endDate), source: meeting.source, exactDates: meeting.meetingDates.length,
        ...(sourceImport ? { sourceImport } : {}) };
    }),
  })) };
}
