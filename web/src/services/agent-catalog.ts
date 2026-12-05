import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { CourseSearchResult } from "@/lib/scheduling-records";
import type { ConflictReview } from "@/lib/conflict-evidence";
import { meetingDatesFor, toDateString, weekdayOf, type Weekday } from "@/lib/scheduling";
import { validateSemesterRequests, type AllocationPolicy, type SemesterRequest } from "@/lib/semester-planner";
import { previewSemesterPlan, type SemesterPreview } from "./semester-planning";
import { reviewScheduleConflicts } from "./conflict-review";
import { ServiceError } from "./errors";
import { historyFactIdentity } from "@/lib/course-history-identity";
import { departmentTableProvenance } from "@/lib/source-provenance";
import { planDifferences, readLive } from "@/lib/plan";


export type AgentCatalogErrorCode = "selection" | "query" | "instructor_query" | "courses_missing" | "mixed_terms" | "ambiguous_identity" | "missing_meetings" | "multiple_meetings" | "missing_dates" | "invalid_schedule" | "conflict_courses_missing" | "conflicts_truncated";
function catalogError(catalogCode: AgentCatalogErrorCode, message: string, courseLabel?: string) {
  return Object.assign(new ServiceError(message, 400), { catalogCode, ...(courseLabel ? { courseLabel } : {}) });
}

const Selection = z.array(z.string().trim().min(1).max(160)).min(1).max(100)
  .refine((ids) => new Set(ids).size === ids.length, "Select distinct courses.");
const Query = z.object({
  query: z.string().trim().max(200).nullish(),
  term: z.string().regex(/^\d{4}(SP|SU|FA|S1|S2)$/).nullish(),
  instructorId: z.string().trim().min(1).max(160).nullish(),
}).strict();

export interface PlanningTermList { terms: { term: string; count: number }[] }
export interface PlanningInstructorSearch {
  instructors: { id: string; name: string; preferredRoomIds: string[]; preferredRoomNames: string[]; preferredBuilding: string | null; requiredFeatures: string[]; historyMisses: number }[];
  truncated: boolean;
}

function selectedIds(input: string[]) {
  const parsed = Selection.safeParse(input);
  if (!parsed.success) throw catalogError("selection", "Select 1–100 distinct stored courses.");
  return parsed.data;
}

export async function listPlanningTerms(): Promise<PlanningTermList> {
  const rows = await prisma.course.groupBy({ by: ["term"], _count: { _all: true }, orderBy: { term: "desc" }, take: 50 });
  return { terms: rows.map((row) => ({ term: row.term, count: row._count._all })) };
}

/** Search authoritative catalogue records, never inferred courses or schedules from model prose. */
export async function queryStoredCourses(input: { query?: string | null; term?: string | null; instructorId?: string | null }): Promise<CourseSearchResult> {
  const parsed = Query.safeParse(input);
  if (!parsed.success) throw catalogError("query", "Provide a course title, code or Class Number; use a term such as 2026FA.");
  const { term, instructorId } = parsed.data;
  const query = parsed.data.query?.trim() ?? "";
  const q = query === "*" ? "" : query;
  const identity = /^([a-z]{2,8})\s*(\d{1,4}[a-z]?)(?:[.\-\s]+(\d{1,4}))?$/i.exec(q);
  const exact: Prisma.CourseWhereInput[] = /^\d+$/.test(q) ? [{ classNumber: q }]
    : identity ? [`${identity[1]} ${identity[2]}`, `${identity[1]}${identity[2]}`].map((code) => ({ code: { equals: code, mode: "insensitive" }, ...(identity[3] ? { section: identity[3] } : {}) })) : [];
  const terms: Prisma.CourseWhereInput[] = exact.length ? exact : [{ code: { contains: q, mode: "insensitive" } }, { title: { contains: q, mode: "insensitive" } }];
  const alias: Prisma.CourseSourceIdentityWhereInput[] = /^\d+$/.test(q) ? [{ classNumber: q }]
    : identity ? [`${identity[1]} ${identity[2]}`, `${identity[1]}${identity[2]}`].map((code) => ({ code: { equals: code, mode: "insensitive" }, ...(identity[3] ? { section: identity[3] } : {}) }))
      : [{ code: { contains: q, mode: "insensitive" } }];
  const rows = await prisma.course.findMany({
    where: {
      ...(term ? { term } : {}), ...(instructorId ? { instructorId } : {}),
      ...(q ? { OR: [...terms, { sourceIdentities: { some: { ...(term ? { term } : {}), OR: alias } } }] } : {}),
    },
    include: { meetings: { include: { room: true } }, sourceIdentities: true, instructor: true },
    orderBy: [{ term: "desc" }, { code: "asc" }, { section: "asc" }], take: 101,
  });
  return {
    query: query || "All stored courses", term: term ?? null, total: rows.length, truncated: rows.length > 100,
    courses: rows.slice(0, 100).map((course) => ({
      id: course.id, term: course.term, classNumber: course.classNumber, code: course.code, section: course.section, title: course.title,
      instructor: course.instructor?.name ?? course.instructorName, instructorId: course.instructorId, enrollment: course.expectedEnrollment,
      aliases: course.sourceIdentities.map((a) => ({ term: a.term, classNumber: a.classNumber, code: a.code, section: a.section, source: a.system })),
      meetings: course.meetings.map((m) => {
        const roomName = m.room?.name ?? m.campusRoom ?? null;
        const live = readLive(m.live);
        const differences = planDifferences({ roomName, days: m.days, startMinute: m.startMinute, endMinute: m.endMinute,
          startDate: toDateString(m.startDate), endDate: toDateString(m.endDate) }, live);
        return { room: roomName, days: m.days, startMinute: m.startMinute, endMinute: m.endMinute,
          from: toDateString(m.startDate), to: toDateString(m.endDate), source: m.source, exactDates: m.meetingDates.length,
          campusRoom: m.roomId ? null : m.campusRoom ?? null,
          ...(m.planStatus ? { planStatus: m.planStatus } : {}),
          liveComparison: !live ? "unrecorded" as const : differences.length ? "differs" as const : "matches" as const,
          liveDifferences: differences,
          ...(m.sourceImport ? { sourceImport: departmentTableProvenance(m.sourceImport) } : {}) };
      }),
    })),
  };
}

export async function findPlanningInstructors(query: string): Promise<PlanningInstructorSearch> {
  const q = query.trim();
  if (!q || q.length > 160) throw catalogError("instructor_query", "Enter an instructor name, or use * to list recorded instructors.");
  const rows = await prisma.instructorProfile.findMany({
    where: q === "*" ? {} : { OR: [{ id: q }, { name: { contains: q, mode: "insensitive" } }] },
    include: { history: { orderBy: { recordedAt: "desc" } } }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 21,
  });
  const roomIds = [...new Set(rows.slice(0, 20).flatMap((profile) => profile.preferredRoomIds))];
  const rooms = roomIds.length ? await prisma.room.findMany({ where: { id: { in: roomIds } }, select: { id: true, name: true } }) : [];
  const roomNames = new Map(rooms.map((room) => [room.id, room.name]));
  return { truncated: rows.length > 20, instructors: rows.slice(0, 20).map((profile) => {
    const facts = new Map<string, typeof profile.history>();
    for (const fact of profile.history) {
      const key = historyFactIdentity(fact);
      facts.set(key, [...(facts.get(key) ?? []), fact]);
    }
    const historyMisses = [...facts.values()].filter((group) => {
      const latest = Math.max(...group.map((fact) => fact.recordedAt.getTime()));
      const newest = group.filter((fact) => fact.recordedAt.getTime() === latest);
      return newest.every((fact) => fact.preferenceSatisfied === false && fact.roomId === newest[0].roomId);
    }).length;
    return { id: profile.id, name: profile.name, preferredRoomIds: profile.preferredRoomIds,
      preferredRoomNames: profile.preferredRoomIds.flatMap((id) => roomNames.get(id) ? [roomNames.get(id)!] : []), preferredBuilding: profile.preferredBuilding,
      requiredFeatures: profile.requiredFeatures, historyMisses };
  }) };
}

/** Build requests solely from the selected stored records. No CSV and no model-supplied meeting facts. */
export async function previewStoredCourses(courseIds: string[], policy: AllocationPolicy = "balanced"): Promise<SemesterPreview> {
  const ids = selectedIds(courseIds);
  const rows = await prisma.course.findMany({ where: { id: { in: ids } }, include: { meetings: true, sourceIdentities: true } });
  if (rows.length !== ids.length) throw catalogError("courses_missing", "Some courses no longer exist. Search again and confirm the selection.");
  if (new Set(rows.map((course) => course.term)).size !== 1) throw catalogError("mixed_terms", "The selected courses belong to different terms. Choose one term before generating a room draft.");
  const aliasOwner = new Map<string, string>();
  for (const course of rows) {
    for (const identity of [{ term: course.term, classNumber: course.classNumber }, ...course.sourceIdentities]) {
      if (!identity.classNumber) continue;
      const key = `${identity.term}:${identity.classNumber}`;
      const existing = aliasOwner.get(key);
      if (existing && existing !== course.id) throw catalogError("ambiguous_identity", "The selected courses contain an ambiguous combined-section identifier. Confirm their identities first.");
      aliasOwner.set(key, course.id);
    }
  }
  const requests: SemesterRequest[] = rows.map((course) => {
    if (course.meetings.length !== 1) throw catalogError(course.meetings.length ? "multiple_meetings" : "missing_meetings", `${course.code}.${course.section} ${course.meetings.length ? "has multiple meeting patterns. Confirm all occurrences first." : "has no recorded meeting time. Complete its course record first."}`, `${course.code}.${course.section}`);
    const m = course.meetings[0];
    const effective = meetingDatesFor(m);
    if (!effective.length) throw catalogError("missing_dates", `${course.code}.${course.section} has no effective meeting dates. Complete its course record first.`, `${course.code}.${course.section}`);
    const days: Weekday[] = m.meetingDates.length ? [...new Set(effective.map((date) => weekdayOf(new Date(`${date}T00:00:00Z`))))] : m.days;
    const startDate = toDateString(m.startDate);
    const endDate = toDateString(m.endDate);
    const actual = new Set(effective);
    const excludedDates = meetingDatesFor({ days, startDate, endDate }).filter((date) => !actual.has(date));
    return {
      id: m.id, title: `${course.code}.${course.section} ${course.title}`, enrollment: course.expectedEnrollment,
      days, startMinute: m.startMinute, endMinute: m.endMinute, startDate, endDate, term: course.term,
      ...(course.classNumber ? { classNumber: course.classNumber } : {}), ...(course.instructorId ? { instructorId: course.instructorId } : {}),
      ...(excludedDates.length ? { excludedDates } : {}),
    };
  });
  try { validateSemesterRequests(requests); }
  catch { throw catalogError("invalid_schedule", "Stored course times, enrollment or term data are incomplete. Review the course records and retry."); }
  return previewSemesterPlan(requests, policy, { storedMeetingIds: requests.map((r) => r.id) });
}

export async function reviewCourseConflicts(courseIds?: string[]): Promise<ConflictReview> {
  if (!courseIds?.length) return reviewScheduleConflicts();
  const ids = selectedIds(courseIds);
  const courses = await prisma.course.findMany({ where: { id: { in: ids } }, select: { id: true, meetings: { select: { id: true } } } });
  if (courses.length !== ids.length) throw catalogError("conflict_courses_missing", "Some courses no longer exist. Search again before reviewing conflicts.");
  const meetingIds = new Set(courses.flatMap((course) => course.meetings.map((m) => m.id)));
  const all = await reviewScheduleConflicts();
  if (all.omittedItems) throw catalogError("conflicts_truncated", "Conflict evidence exceeds the display limit, so this selection may be incomplete. Ask an administrator to review the data scope first.");
  const items = all.items.filter((item) => item.sides.some((side) => meetingIds.has(side.id)));
  return {
    ...all, items, omittedItems: 0,
    counts: { overlap: items.filter((item) => item.classification === "overlap").length,
      possibleDuplicate: items.filter((item) => item.classification === "possible_duplicate").length,
      sourceDisagreement: items.filter((item) => item.classification === "source_disagreement").length },
  };
}
