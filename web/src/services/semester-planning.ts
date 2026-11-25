import { integrationMode, type IntegrationMode } from "@/integrations/types";
import { twentyFiveLiveMode } from "@/integrations/twentyfive-live";
import { unknownPlanningCoverage, type PlanningCoverage } from "@/lib/planning-provenance";
import { prisma } from "@/lib/prisma";
import { planSemester, validateSemesterRequests, type AllocationPolicy, type PlannerBusySlot, type SemesterPlan, type SemesterRequest } from "@/lib/semester-planner";
import { meetingDatesFor, toDateString } from "@/lib/scheduling";
import { courseLabel } from "./labels";
import { ServiceError } from "./errors";

export interface SemesterPreview {
  plan: SemesterPlan;
  generatedAt: string;
  coverage: PlanningCoverage[];
  sources: {
    googleCalendarMode: IntegrationMode;
    twentyFiveLiveMode: IntegrationMode | "file";
    lastGoogleSync: string | null;
    lastTwentyFiveLiveSync: string | null;
  };
}

/** Preview only: reads the stored schedule, never refreshes a source or creates bookings. */
export async function previewSemesterPlan(requests: SemesterRequest[], policy: AllocationPolicy = "balanced", stored?: { storedMeetingIds: string[] }): Promise<SemesterPreview> {
  requests = validateSemesterRequests(requests);
  const identifiedRequests = requests.filter((request): request is SemesterRequest & { term: string; classNumber: string } => Boolean(request.term && request.classNumber));
  const [rooms, meetings, reservations, syncs, identifiedCourses] = await Promise.all([
    prisma.room.findMany({ orderBy: { name: "asc" } }),
    prisma.meeting.findMany({ include: { course: true } }),
    prisma.roomReservation.findMany({ where: { status: "ACTIVE" } }),
    prisma.syncRun.findMany({
      where: { status: "SUCCESS" },
      orderBy: { finishedAt: "desc" },
      distinct: ["system"],
    }),
    identifiedRequests.length ? prisma.course.findMany({
      where: { OR: identifiedRequests.flatMap(({ term, classNumber }) => [
        { term, classNumber },
        { sourceIdentities: { some: { term, classNumber } } },
      ]) },
      select: { id: true, term: true, classNumber: true, instructorId: true, sourceIdentities: { select: { term: true, classNumber: true } } },
    }) : Promise.resolve([]),
  ]);
  const releasedMeetingIds = stored?.storedMeetingIds ?? [];
  if (stored && (releasedMeetingIds.length !== requests.length || new Set(releasedMeetingIds).size !== requests.length)) {
    throw new ServiceError("已选课程与已存课次不一致，请重新选择课程。", 400);
  }
  // This authority is available only to the catalogue service, never the CSV/HTTP body.
  // Revalidate against this read's source records so a stale catalogue selection cannot
  // release a changed or unrelated occupancy, including legacy courses without Class Numbers.
  for (const id of releasedMeetingIds) {
    const meeting = meetings.find((item) => item.id === id);
    const request = requests.find((item) => item.id === id);
    if (!meeting || !request || meetings.filter((item) => item.course.id === meeting.course.id).length !== 1 ||
      request.term !== meeting.course.term || request.enrollment !== meeting.course.expectedEnrollment ||
      request.startMinute !== meeting.startMinute || request.endMinute !== meeting.endMinute ||
      request.startDate !== toDateString(meeting.startDate) || request.endDate !== toDateString(meeting.endDate) ||
      (request.instructorId ?? null) !== meeting.course.instructorId ||
      (request.classNumber ?? null) !== meeting.course.classNumber ||
      JSON.stringify(meetingDatesFor(request)) !== JSON.stringify(meetingDatesFor(meeting))) {
      throw new ServiceError("课程资料已改变或上课模式不完整，请重新查询后再安排教室。", 400);
    }
  }
  const replannedCourses = new Map<string, { term: string; classNumber: string; requestId: string }>();
  for (const request of identifiedRequests) {
    const matches = identifiedCourses.filter((course) =>
      (course.term === request.term && course.classNumber === request.classNumber) ||
      course.sourceIdentities.some((alias) => alias.term === request.term && alias.classNumber === request.classNumber));
    if (matches.length > 1 || matches.some((course) => course.term !== request.term)) {
      throw new ServiceError(`Request "${request.id}" has an ambiguous stored term and Class Number identity; confirm the linked course before replanning.`, 400);
    }
    const stored = matches[0];
    if (!stored) continue;
    const previous = replannedCourses.get(stored.id);
    if (previous) {
      throw new ServiceError(`Requests "${previous.requestId}" and "${request.id}" refer to combined sections of the same stored course. Submit one combined activity after confirming its enrollment and linked sections.`, 400);
    }
    if (meetings.filter((meeting) => meeting.course.id === stored.id).length > 1) {
      throw new ServiceError(`Request "${request.id}" identifies a course with multiple meeting patterns. This workflow replans one pattern only; confirm every linked meeting with an administrator before changing rooms.`, 400);
    }
    if (stored.instructorId) {
      if (request.instructorId && request.instructorId !== stored.instructorId) {
        throw new ServiceError(`Request "${request.id}" names a different instructor from the stored course. Room planning preserves the linked teacher; confirm a teacher change separately.`, 400);
      }
      request.instructorId = stored.instructorId;
    }
    replannedCourses.set(stored.id, { term: request.term, classNumber: request.classNumber, requestId: request.id });
  }
  const instructorIds = [...new Set(requests.flatMap((request) => request.instructorId ? [request.instructorId] : []))];
  const [profiles, history] = await Promise.all([
    prisma.instructorProfile.findMany({ where: { id: { in: instructorIds } } }),
    prisma.assignmentHistory.findMany({ where: { instructorId: { in: instructorIds } }, orderBy: { recordedAt: "desc" } }),
  ]);
  const meetingIdentity = (course: { id: string; term: string; classNumber: string | null }) => {
    const verified = replannedCourses.get(course.id);
    return { term: verified?.term ?? course.term, classNumber: verified?.classNumber ?? course.classNumber ?? undefined };
  };
  // Keep all active occupancies. The existing mirror filter matches course names/times without
  // matching the full date/day coverage, which can hide a booking in a different semester.
  // Duplicate intervals do not affect feasibility; dropping a real interval would.
  const occupants = [
    ...meetings.map((meeting) => ({ ...meeting, label: courseLabel(meeting.course), ...meetingIdentity(meeting.course), instructorId: meeting.course.instructorId ?? undefined })),
    ...reservations.map((reservation) => ({ ...reservation, label: reservation.title })),
  ];
  const busyByRoom: Record<string, PlannerBusySlot[]> = {};
  for (const occupant of occupants) {
    if (!occupant.roomId) continue;
    const slots = busyByRoom[occupant.roomId] ?? [];
    slots.push({
      id: occupant.id,
      label: occupant.label,
      days: occupant.days,
      startMinute: occupant.startMinute,
      endMinute: occupant.endMinute,
      startDate: toDateString(occupant.startDate),
      endDate: toDateString(occupant.endDate),
      ...("meetingDates" in occupant ? { meetingDates: occupant.meetingDates } : {}),
      ...("excludedDates" in occupant ? { excludedDates: occupant.excludedDates } : {}),
      ...("term" in occupant ? { term: occupant.term, classNumber: occupant.classNumber, instructorId: occupant.instructorId } : {}),
    });
    busyByRoom[occupant.roomId] = slots;
  }

  const plan = planSemester({
    requests,
    rooms: rooms.map(({ id, name, capacity, category, building, features, location }) => ({ id, name, capacity, category, building, features, location })),
    busyByRoom,
    instructorBusy: meetings.map((meeting) => ({
      id: meeting.id,
      label: courseLabel(meeting.course),
      instructorId: meeting.course.instructorId ?? undefined,
      ...meetingIdentity(meeting.course),
      days: meeting.days,
      startMinute: meeting.startMinute,
      endMinute: meeting.endMinute,
      startDate: toDateString(meeting.startDate),
      endDate: toDateString(meeting.endDate),
      meetingDates: meeting.meetingDates,
      excludedDates: meeting.excludedDates,
    })),
    instructors: profiles,
    history,
    policy,
    releasedMeetingIds,
  });
  const last = (system: string) => syncs.find((sync) => sync.system === system)?.finishedAt?.toISOString() ?? null;
  const sources = {
    googleCalendarMode: integrationMode("GOOGLE_CALENDAR_MODE"),
    twentyFiveLiveMode: twentyFiveLiveMode(),
    lastGoogleSync: last("GOOGLE_CALENDAR"),
    lastTwentyFiveLiveSync: last("TWENTYFIVE_LIVE"),
  };

  plan.warnings.push("These proposals use the loaded schedule. They do not confirm current availability or reserve any room.");
  plan.warnings.push("A recorded sync time does not establish coverage of every date in this semester. Check the full target window before booking.");
  if (sources.googleCalendarMode !== "live") {
    plan.warnings.push(`Google Calendar is configured in ${sources.googleCalendarMode} mode; these proposals are not verified against live room calendars.`);
  } else if (!sources.lastGoogleSync) {
    plan.warnings.push("No successful Google Calendar sync is recorded. The loaded schedule may be incomplete.");
  }
  if (sources.twentyFiveLiveMode === "file") {
    plan.warnings.push("25Live uses an ITS export snapshot, not a live query. Its reporting window and holiday exceptions require departmental review.");
  } else if (sources.twentyFiveLiveMode !== "live") {
    plan.warnings.push(`25Live is configured in ${sources.twentyFiveLiveMode} mode. Verify course/enrollment data with the department before approving a plan.`);
  } else {
    plan.warnings.push("25Live live access is not implemented in this version. A live configuration value is not a successful API check.");
  }

  return { plan, sources, coverage: unknownPlanningCoverage(requests, rooms), generatedAt: new Date().toISOString() };
}
