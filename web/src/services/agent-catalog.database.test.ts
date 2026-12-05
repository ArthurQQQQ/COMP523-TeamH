import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { findPlanningInstructors, listPlanningTerms, previewStoredCourses, queryStoredCourses, reviewCourseConflicts } from "./agent-catalog";
import { runPlanningAssistant } from "./planning-agent";
import { previewSemesterPlan } from "./semester-planning";
import type { OpenRouterMessage } from "@/integrations/openrouter";

const enabled = process.env.RUN_AGENT_DB_TESTS === "1";
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/invalid");
  if (url.pathname !== "/comp523_agent_demo" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    throw new Error("Agent database regression requires the isolated loopback comp523_agent_demo database.");
  }
}

describe.skipIf(!enabled)("Agent catalogue isolated database regression", () => {
  const marker = randomUUID().replaceAll("-", "").slice(0, 12);
  const profileIds: string[] = [];
  const courseIds: string[] = [];
  const reservationIds: string[] = [];
  let original: Awaited<ReturnType<typeof snapshot>>;
  let work: Promise<void> | undefined;

  async function snapshot() {
    const [courses, meetings, reservations, rooms] = await Promise.all([
      prisma.course.findMany({ where: { id: { notIn: courseIds } }, orderBy: { id: "asc" } }),
      prisma.meeting.findMany({ where: { courseId: { notIn: courseIds } }, orderBy: { id: "asc" } }),
      prisma.roomReservation.findMany({ where: { id: { notIn: reservationIds } }, orderBy: { id: "asc" } }),
      prisma.room.findMany({ orderBy: { id: "asc" } }),
    ]);
    return { courses, meetings, reservations, rooms };
  }

  beforeAll(async () => { original = await snapshot(); });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => {
    try {
      // A test timeout does not cancel its async body. Let it settle before any
      // owned-row cleanup so a late write cannot race deletion of its parent.
      await work?.catch(() => undefined);
      await prisma.$transaction([
        prisma.roomReservation.deleteMany({ where: { id: { in: reservationIds } } }),
        prisma.course.deleteMany({ where: { id: { in: courseIds } } }),
        prisma.assignmentHistory.deleteMany({ where: { instructorId: { in: profileIds } } }),
        prisma.instructorProfile.deleteMany({ where: { id: { in: profileIds } } }),
      ]);
      if (original) expect(await snapshot()).toEqual(original);
    } finally { await prisma.$disconnect(); }
  }, 120_000);

  it("runs no-CSV selection, history-aware allocation and source review without mutating existing records", async () => {
    work = (async () => {
    vi.stubEnv("GOOGLE_CALENDAR_MODE", "mock"); vi.stubEnv("TWENTYFIVE_LIVE_MODE", "mock");
    const preferred = await prisma.room.findUniqueOrThrow({ where: { name: "FB009" } });
    const eligible = await prisma.room.count({ where: { category: "Classroom", capacity: { gte: 20 } } });
    expect(eligible).toBeGreaterThanOrEqual(3);

    for (const suffix of ["A", "B"]) {
      const teacher = await prisma.instructorProfile.create({ data: { name: `Agent catalogue ${marker} ${suffix}`, preferredRoomIds: [preferred.id] } });
      profileIds.push(teacher.id);
      const course = await prisma.course.create({ data: {
        term: "2027SP", code: "TEST 790", section: `${marker}${suffix}`, title: `Agent catalogue ${marker} ${suffix}`,
        classNumber: null, instructorId: teacher.id, expectedEnrollment: 20,
        meetings: { create: { roomId: preferred.id, days: ["MON"], startMinute: 540, endMinute: 590,
          startDate: new Date("2027-01-11T00:00:00Z"), endDate: new Date("2027-01-11T00:00:00Z"),
          meetingDates: ["2027-01-11"], source: "TWENTYFIVE_LIVE", externalId: `agent-catalog-${marker}-${suffix}` } },
      }, include: { meetings: true } });
      courseIds.push(course.id);
    }
    await prisma.assignmentHistory.create({ data: { instructorId: profileIds[0], roomId: preferred.id, term: "2026FA", classNumber: "00789", identityKey: "class:00789",
      courseLabel: `Agent prior ${marker}`, preferenceSatisfied: false } });

    const searched = await queryStoredCourses({ query: marker, term: "2027SP" });
    expect(searched.courses.map((course) => course.id).sort()).toEqual([...courseIds].sort());
    expect(searched.courses.every((course) => course.classNumber === null)).toBe(true);
    const byTeacher = await queryStoredCourses({ term: "2027SP", instructorId: profileIds[0] });
    expect(byTeacher.courses.map((course) => course.id)).toEqual([courseIds[0]]);
    const terms = await listPlanningTerms();
    expect(terms.terms.find((term) => term.term === "2027SP")?.count).toBeGreaterThanOrEqual(2);
    const instructors = await findPlanningInstructors(marker);
    expect(instructors.instructors).toHaveLength(2);
    expect(instructors.instructors.find((teacher) => teacher.id === profileIds[0])).toMatchObject({ preferredRoomNames: ["FB009"], historyMisses: 1 });

    const preview = await previewStoredCourses(courseIds, "balanced");
    expect(preview.plan.summary).toEqual({ requested: 2, proposed: 2, unassigned: 0 });
    const assignedA = preview.plan.assignments.find((assignment) => assignment.request.instructorId === profileIds[0]);
    const assignedB = preview.plan.assignments.find((assignment) => assignment.request.instructorId === profileIds[1]);
    expect(assignedA?.room.id).toBe(preferred.id);
    expect(assignedB?.room.id).not.toBe(preferred.id);
    expect(assignedB!.room.capacity).toBeGreaterThanOrEqual(20);
    expect(preview.plan.instructorOutcomes?.find((row) => row.instructorId === profileIds[0])).toMatchObject({ preferencesMet: 1, historyMisses: 1 });
    expect(await snapshot()).toEqual(original);

    // Exercise the complete Chinese orchestration contract with a controlled
    // model transport and real database tools; this never invokes a provider.
    let round = 0;
    const agent = await runPlanningAssistant({ action: "chat", message: `请给 2027SP 学期的 ${marker} 两门测试课根据老师偏好和历史公平分房。` }, {
      authorize: async () => "agent-db-test@example.invalid", listRooms: () => prisma.room.findMany(), preview: previewSemesterPlan,
      listPlanningTerms, queryStoredCourses, findPlanningInstructors, previewStoredCourses, reviewCourseConflicts,
      model: { complete: async (): Promise<OpenRouterMessage> => {
        round++;
        const tool = round === 1 ? { name: "list_terms", args: {} }
          : round === 2 ? { name: "search_courses", args: { query: marker, term: "2027SP", instructorId: null } }
            : round === 3 ? { name: "preview_stored_courses", args: { courseIds: null, policy: "balanced" } } : null;
        return tool ? { role: "assistant", content: null, tool_calls: [{ id: `db-call-${round}`, type: "function", function: { name: tool.name, arguments: JSON.stringify(tool.args) } }] }
          : { role: "assistant", content: "我已经预订了不存在的 FAKE999。" };
      } },
    });
    expect(agent.mode).toBe("model");
    expect(agent.preview?.plan.summary).toEqual({ requested: 2, proposed: 2, unassigned: 0 });
    expect(agent.activity.map((item) => item.tool)).toEqual(["list_terms", "search_courses", "preview_stored_courses"]);
    expect(agent.explanation).toContain("已从数据库读取 2 门课程");
    expect(agent.explanation).not.toContain("FAKE999");
    expect(await snapshot()).toEqual(original);

    const reservation = await prisma.roomReservation.create({ data: {
      roomId: preferred.id, title: `Agent source reservation ${marker}`, days: ["MON"], startMinute: 540, endMinute: 590,
      startDate: new Date("2027-01-11T00:00:00Z"), endDate: new Date("2027-01-11T00:00:00Z"),
      source: "GOOGLE_CALENDAR", externalId: `agent-reservation-${marker}`, createdBy: "agent-database-regression",
    } });
    reservationIds.push(reservation.id);
    const blocked = await previewStoredCourses(courseIds, "balanced");
    expect(blocked.plan.summary.proposed).toBe(2);
    expect(blocked.plan.assignments.every((assignment) => assignment.room.id !== preferred.id)).toBe(true);
    expect(await prisma.roomReservation.findUnique({ where: { id: reservation.id } })).toEqual(reservation);
    const evidence = await reviewCourseConflicts([courseIds[0]]);
    expect(evidence.items.some((item) => item.sides.some((side) => side.id === reservation.id) && item.overlappingDates.includes("2027-01-11"))).toBe(true);
    expect(await snapshot()).toEqual(original);
    })();
    await work;
  }, 60_000);
});
