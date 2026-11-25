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

const Selection = z.array(z.string().trim().min(1).max(160)).min(1).max(100)
  .refine((ids) => new Set(ids).size === ids.length, "请选择不同的课程。");
const Query = z.object({
  query: z.string().trim().max(200).nullish(),
  term: z.string().regex(/^\d{4}(SP|SU|FA)$/).nullish(),
  instructorId: z.string().trim().min(1).max(160).nullish(),
}).strict();

export interface PlanningTermList { terms: { term: string; count: number }[] }
export interface PlanningInstructorSearch {
  instructors: { id: string; name: string; preferredRoomIds: string[]; preferredRoomNames: string[]; preferredBuilding: string | null; requiredFeatures: string[]; historyMisses: number }[];
  truncated: boolean;
}

function selectedIds(input: string[]) {
  const parsed = Selection.safeParse(input);
  if (!parsed.success) throw new ServiceError("请选择 1–100 门不同的已存课程。", 400);
  return parsed.data;
}

export async function listPlanningTerms(): Promise<PlanningTermList> {
  const rows = await prisma.course.groupBy({ by: ["term"], _count: { _all: true }, orderBy: { term: "desc" }, take: 50 });
  return { terms: rows.map((row) => ({ term: row.term, count: row._count._all })) };
}

/** Search authoritative catalogue records, never inferred courses or schedules from model prose. */
export async function queryStoredCourses(input: { query?: string | null; term?: string | null; instructorId?: string | null }): Promise<CourseSearchResult> {
  const parsed = Query.safeParse(input);
  if (!parsed.success) throw new ServiceError("请提供课程名称、代码或 Class Number；学期使用 2026FA 这样的格式。", 400);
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
    query: query || "全部已存课程", term: term ?? null, total: rows.length, truncated: rows.length > 100,
    courses: rows.slice(0, 100).map((course) => ({
      id: course.id, term: course.term, classNumber: course.classNumber, code: course.code, section: course.section, title: course.title,
      instructor: course.instructor?.name ?? course.instructorName, instructorId: course.instructorId, enrollment: course.expectedEnrollment,
      aliases: course.sourceIdentities.map((a) => ({ term: a.term, classNumber: a.classNumber, code: a.code, section: a.section, source: a.system })),
      meetings: course.meetings.map((m) => ({ room: m.room?.name ?? null, days: m.days, startMinute: m.startMinute, endMinute: m.endMinute,
        from: toDateString(m.startDate), to: toDateString(m.endDate), source: m.source, exactDates: m.meetingDates.length })),
    })),
  };
}

export async function findPlanningInstructors(query: string): Promise<PlanningInstructorSearch> {
  const q = query.trim();
  if (!q || q.length > 160) throw new ServiceError("请输入教师姓名，或用 * 查看已登记教师。", 400);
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
      const key = `${fact.term}:${fact.classNumber ? `class:${fact.classNumber}` : `course:${fact.courseLabel.trim().replace(/\s+/g, " ").toLowerCase()}`}`;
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
  if (rows.length !== ids.length) throw new ServiceError("部分课程不存在或已删除，请重新查询并选择课程。", 400);
  if (new Set(rows.map((course) => course.term)).size !== 1) throw new ServiceError("这些课程来自不同学期。请先确定一个学期，再生成分房草案。", 400);
  const aliasOwner = new Map<string, string>();
  for (const course of rows) {
    for (const identity of [{ term: course.term, classNumber: course.classNumber }, ...course.sourceIdentities]) {
      if (!identity.classNumber) continue;
      const key = `${identity.term}:${identity.classNumber}`;
      const existing = aliasOwner.get(key);
      if (existing && existing !== course.id) throw new ServiceError("所选课程包含歧义的合班编号，请先核对课程身份。", 400);
      aliasOwner.set(key, course.id);
    }
  }
  const requests: SemesterRequest[] = rows.map((course) => {
    if (course.meetings.length !== 1) throw new ServiceError(`${course.code}.${course.section} ${course.meetings.length ? "有多个上课模式，请先确认全部课次" : "没有上课时间，请先补充课程资料"}。`, 400);
    const m = course.meetings[0];
    const effective = meetingDatesFor(m);
    if (!effective.length) throw new ServiceError(`${course.code}.${course.section} 没有有效上课日期，请先补充课程资料。`, 400);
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
  catch { throw new ServiceError("已存课程的时间、人数或学期资料不完整，请核对课程资料后重试。", 400); }
  return previewSemesterPlan(requests, policy, { storedMeetingIds: requests.map((r) => r.id) });
}

export async function reviewCourseConflicts(courseIds?: string[]): Promise<ConflictReview> {
  if (!courseIds?.length) return reviewScheduleConflicts();
  const ids = selectedIds(courseIds);
  const courses = await prisma.course.findMany({ where: { id: { in: ids } }, select: { id: true, meetings: { select: { id: true } } } });
  if (courses.length !== ids.length) throw new ServiceError("部分课程不存在，请重新查询课程再查看冲突。", 400);
  const meetingIds = new Set(courses.flatMap((course) => course.meetings.map((m) => m.id)));
  const all = await reviewScheduleConflicts();
  if (all.omittedItems) throw new ServiceError("当前冲突证据超过可显示上限，无法保证这次筛选完整，请先由管理员检查数据范围。", 400);
  const items = all.items.filter((item) => item.sides.some((side) => meetingIds.has(side.id)));
  return {
    ...all, items, omittedItems: 0,
    counts: { overlap: items.filter((item) => item.classification === "overlap").length,
      possibleDuplicate: items.filter((item) => item.classification === "possible_duplicate").length,
      sourceDisagreement: items.filter((item) => item.classification === "source_disagreement").length },
  };
}
