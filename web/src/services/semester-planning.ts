import { integrationMode, type IntegrationMode } from "@/integrations/types";
import { twentyFiveLiveMode } from "@/integrations/twentyfive-live";
import { unknownPlanningCoverage, type PlanningCoverage } from "@/lib/planning-provenance";
import { prisma } from "@/lib/prisma";
import { planSemester, validateSemesterRequests, type AllocationPolicy, type PlannerBusySlot, type SemesterPlan, type SemesterRequest } from "@/lib/semester-planner";
import { meetingDatesFor, toDateString, weekdayOf } from "@/lib/scheduling";
import { PreferredTimeWindows, fitsPreferredTimeWindows } from "@/lib/instructor-time-preferences";
import { courseLabel } from "./labels";
import { ServiceError } from "./errors";
import { deriveTeachingExperience, type TeachingExperience } from "@/lib/teaching-experience";
import { isHistorySpecialCourse, normalizeHistoryCourseCode, normalizeHistoryTopic } from "@/lib/course-history-identity";
import { isSingleHistoricalInstructorName, normalizeHistoricalInstructorName, type HistoricalEvidenceRecord } from "@/lib/historical-evidence";
import { findHistoricalRoomEvidence } from "./historical-evidence";

export interface SemesterPreview {
  plan: SemesterPlan;
  generatedAt: string;
  coverage: PlanningCoverage[];
  sources: {
    googleCalendarMode: IntegrationMode;
    twentyFiveLiveMode: IntegrationMode | "file";
    lastGoogleSync: string | null;
    lastTwentyFiveLiveSync: string | null;
    lastDepartmentTableImport?: string;
  };
  teachingEvidence?: { requestId: string; instructorId: string; instructorName: string; courseCode: string; courseTopic: string; priorRoomNames: string[]; experience: TeachingExperience }[];
  historicalEvidence?: { requestId: string; records: HistoricalEvidenceRecord[]; confirmedRoomNames: string[]; pendingRoomNames: string[] }[];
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
      select: { id: true, term: true, classNumber: true, instructorId: true, instructorName: true, code: true, title: true, sourceIdentities: { select: { term: true, classNumber: true } } },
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
  const currentCourses = new Map<string, { code?: string; title?: string; instructorId?: string | null; instructorName?: string | null }>();
  for (const id of releasedMeetingIds) currentCourses.set(id, meetings.find((meeting) => meeting.id === id)!.course);
  for (const request of identifiedRequests) {
    const matches = identifiedCourses.filter((course) =>
      (course.term === request.term && course.classNumber === request.classNumber) ||
      course.sourceIdentities.some((alias) => alias.term === request.term && alias.classNumber === request.classNumber));
    if (matches.length > 1 || matches.some((course) => course.term !== request.term)) {
      throw new ServiceError(`Request "${request.id}" has an ambiguous stored term and Class Number identity; confirm the linked course before replanning.`, 400);
    }
    const stored = matches[0];
    if (!stored) continue;
    currentCourses.set(request.id, stored);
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
    } else if (stored.instructorName?.trim() && request.instructorId) {
      throw new ServiceError(`Request "${request.id}" cannot replace the unresolved stored instructor with another profile. Confirm the teacher link separately.`, 400);
    }
    replannedCourses.set(stored.id, { term: request.term, classNumber: request.classNumber, requestId: request.id });
  }
  const providedNames = new Map(requests.map((request) => [request.id, request.instructorName]));
  for (const request of requests) {
    const current = currentCourses.get(request.id);
    if (!current) continue;
    request.courseCode = normalizeHistoryCourseCode(current.code) ?? undefined;
    request.courseTopic = current.title?.trim() || undefined;
    request.instructorName = current.instructorName?.trim() || undefined;
  }
  const knownIds = [...new Set(requests.flatMap((request) => request.instructorId ? [request.instructorId] : []))];
  // Name-only historical sources may link to an existing profile only through a
  // unique exact full-name token match. No nicknames or initial expansion.
  const nameOnly = requests.some((request) => request.instructorName && !request.instructorId);
  const archivePolicy = policy === "teaching-continuity" || policy === "historical-evidence";
  const readAllNames = nameOnly || archivePolicy;
  const profileReadLimit = 10_000;
  // A linked ID cannot identify an archive row that records only a shared name.
  // Check the complete bounded name inventory, including profiles outside knownIds.
  const loadedProfiles = readAllNames
    ? await prisma.instructorProfile.findMany({ orderBy: { id: "asc" }, take: profileReadLimit + 1 })
    : await prisma.instructorProfile.findMany({ where: { id: { in: knownIds } } });
  if (readAllNames && loadedProfiles.length > profileReadLimit) {
    throw new ServiceError("The instructor identity read limit was reached. No incomplete name match or historical room priority was used; ask an administrator to review the profile inventory.", 400);
  }
  const fullNameCounts = new Map<string, number>();
  for (const profile of loadedProfiles) {
    const name = normalizeHistoricalInstructorName(profile.name);
    if (name) fullNameCounts.set(name, (fullNameCounts.get(name) ?? 0) + 1);
  }
  const ambiguousArchiveRequests = new Set<string>();
  const identityWarnings: string[] = [];
  for (const request of requests) {
    const requestedName = providedNames.get(request.id);
    const current = currentCourses.get(request.id);
    let profile = request.instructorId ? loadedProfiles.find((profile) => profile.id === request.instructorId) : undefined;
    if (!request.instructorId && request.instructorName) {
      const name = normalizeHistoricalInstructorName(request.instructorName);
      const matches = loadedProfiles.filter((profile) => normalizeHistoricalInstructorName(profile.name) === name);
      if (name && matches.length === 1) {
        profile = matches[0];
        request.instructorId = profile.id;
      } else if (matches.length > 1) identityWarnings.push(`Request "${request.id}" matches multiple instructor profiles by full name. No profile preferences were inferred; exact-name teaching conflicts are still checked.`);
    }
    const authoritativeName = profile?.name ?? current?.instructorName;
    if (requestedName && authoritativeName && normalizeHistoricalInstructorName(requestedName) !== normalizeHistoricalInstructorName(authoritativeName)) {
      throw new ServiceError(`Request "${request.id}" has an instructor name inconsistent with the stored instructor. Confirm a teacher change separately.`, 400);
    }
    if (profile) request.instructorName = profile.name;
    if (archivePolicy && request.instructorName && !isSingleHistoricalInstructorName(request.instructorName)) {
      ambiguousArchiveRequests.add(request.id);
      identityWarnings.push(`Request "${request.id}" does not identify one instructor by a full personal name. Historical room priority was withheld; confirm the actual teacher instead of using a team or placeholder label.`);
    }
    if (archivePolicy && request.instructorName && (fullNameCounts.get(normalizeHistoricalInstructorName(request.instructorName)) ?? 0) > 1) {
      ambiguousArchiveRequests.add(request.id);
      identityWarnings.push(`Request "${request.id}" matches multiple instructor profiles by full name. Historical room priority was withheld because a name-only source cannot distinguish these people; linked teacher and exact-name conflict checks are retained.`);
    }
    if (!request.instructorId && request.instructorName) identityWarnings.push(`Request "${request.id}" has no unique linked instructor profile. Exact full-name matches in the loaded schedule are checked; unmatched or missing teacher names remain unknown.`);
    if (!request.instructorId && !request.instructorName) identityWarnings.push(`Request "${request.id}" has no instructor identity. Teacher availability cannot be established from the loaded schedule.`);
  }
  const instructorIds = [...new Set(requests.flatMap((request) => request.instructorId ? [request.instructorId] : []))];
  const profiles = loadedProfiles.filter((profile) => instructorIds.includes(profile.id));
  const history = await prisma.assignmentHistory.findMany({ where: { instructorId: { in: instructorIds } }, orderBy: { recordedAt: "desc" } });
  const asOf = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const teachingEvidence: NonNullable<SemesterPreview["teachingEvidence"]> = requests.flatMap((request) => {
    if (!request.instructorId || !request.term) return [];
    const profile = profiles.find((profile) => profile.id === request.instructorId);
    if (!profile || !request.courseCode) return [];
    const special = isHistorySpecialCourse(request.courseCode);
    const experience = deriveTeachingExperience({ ...profile, uncStartDate: profile.uncStartDate ?? null }, history, {
      term: request.term, courseCode: request.courseCode, courseTopic: request.courseTopic, isSpecialTopic: special,
    }, asOf);
    return [{ requestId: request.id, instructorId: profile.id, instructorName: profile.name, courseCode: request.courseCode, courseTopic: request.courseTopic ?? "",
      priorRoomNames: experience.courseExperience.priorRoomIds.flatMap((id) => rooms.find((room) => room.id === id)?.name ?? []), experience }];
  });
  const verifiedTeachingRooms = Object.fromEntries(teachingEvidence.map((evidence) => [evidence.requestId, evidence.experience.courseExperience.priorRoomIds]));
  const ordinal = (term: string) => { const match = /^(\d{4})(SP|SU|FA)$/u.exec(term); return match ? Number(match[1]) * 3 + ["SP", "SU", "FA"].indexOf(match[2]) : null; };
  const historicalEvidence = (await Promise.all(requests.map(async (request) => {
    if (!archivePolicy || ambiguousArchiveRequests.has(request.id)) return null;
    const code = normalizeHistoryCourseCode(request.courseCode);
    const target = request.term ? ordinal(request.term) : null;
    if (!code || !request.instructorName || !request.term || target === null) return null;
    const topic = isHistorySpecialCourse(code) ? request.courseTopic ?? null : null;
    if (isHistorySpecialCourse(code) && (!normalizeHistoryTopic(topic) || normalizeHistoryCourseCode(topic) === code || normalizeHistoryTopic(topic) === "special topics")) return null;
    const found = await findHistoricalRoomEvidence({ courseCode: code, topic, instructorName: request.instructorName, targetTerm: request.term });
    // Preserve the service boundary defensively: only literal prior published
    // evidence can become a criterion, and only an exact current room name maps.
    const records = found.filter((record) => {
      const term = ordinal(record.term);
      return term !== null && term < target && record.evidenceKind === "published_course_schedule" &&
        (record.reviewStatus === "PENDING" || record.reviewStatus === "CONFIRMED") &&
        isSingleHistoricalInstructorName(record.instructorName) &&
        [record.courseCode, ...record.courseAliases].some((alias) => normalizeHistoryCourseCode(alias) === code) &&
        normalizeHistoricalInstructorName(record.instructorName ?? "") === normalizeHistoricalInstructorName(request.instructorName!) &&
        (!isHistorySpecialCourse(code) || normalizeHistoryTopic(record.title) === normalizeHistoryTopic(topic));
    });
    const roomNames = (status: "PENDING" | "CONFIRMED") => [...new Set(records.flatMap((record) => record.reviewStatus === status && record.roomName && rooms.some((room) => room.name === record.roomName) ? [record.roomName] : []))].sort();
    return { requestId: request.id, records, confirmedRoomNames: roomNames("CONFIRMED"), pendingRoomNames: roomNames("PENDING") };
  }))).filter((entry): entry is NonNullable<typeof entry> => entry !== null && entry.records.length > 0);
  const publishedTeachingRooms: Record<string, string[]> = {};
  for (const evidence of historicalEvidence) {
    const ids = (names: string[]) => rooms.filter((room) => names.includes(room.name)).map((room) => room.id);
    verifiedTeachingRooms[evidence.requestId] = [...new Set([...(verifiedTeachingRooms[evidence.requestId] ?? []), ...ids(evidence.confirmedRoomNames)])];
    if (policy === "historical-evidence") publishedTeachingRooms[evidence.requestId] = ids(evidence.pendingRoomNames);
  }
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
      instructorName: meeting.course.instructorId ? loadedProfiles.find((profile) => profile.id === meeting.course.instructorId)?.name ?? meeting.course.instructorName ?? undefined : meeting.course.instructorName ?? undefined,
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
    verifiedTeachingRooms,
    publishedTeachingRooms,
  });
  const last = (system: string) => syncs.find((sync) => sync.system === system)?.finishedAt?.toISOString() ?? null;
  const lastDepartmentTableImport = last("DEPARTMENT_TABLE");
  const sources = {
    googleCalendarMode: integrationMode("GOOGLE_CALENDAR_MODE"),
    twentyFiveLiveMode: twentyFiveLiveMode(),
    lastGoogleSync: last("GOOGLE_CALENDAR"),
    lastTwentyFiveLiveSync: last("TWENTYFIVE_LIVE"),
    ...(lastDepartmentTableImport ? { lastDepartmentTableImport } : {}),
  };

  plan.warnings.push("These proposals use the loaded schedule. They do not confirm current availability or reserve any room.");
  plan.warnings.push(...identityWarnings);
  for (const request of requests) {
    const profile = loadedProfiles.find((profile) => profile.id === request.instructorId);
    if (!profile) continue;
    const windows = PreferredTimeWindows.safeParse(profile.preferredTimeWindows ?? []);
    if (!windows.success) { plan.warnings.push(`Instructor ${profile.name} has invalid recorded time preferences. They were not used; a scheduler must review the profile.`); continue; }
    const days = [...new Set(meetingDatesFor(request).map((date) => weekdayOf(new Date(`${date}T00:00:00Z`))))];
    if (!fitsPreferredTimeWindows(windows.data, { ...request, days })) plan.warnings.push(`Request "${request.id}" is outside ${profile.name}'s preferred meeting-time windows (America/New_York). These preferences are advisory; the recorded course days and times were preserved.`);
  }
  plan.warnings.push("A recorded sync time does not establish coverage of every date in this semester. Check the full target window before booking.");
  if (sources.lastDepartmentTableImport) {
    plan.warnings.push(`Department table data was last imported at ${sources.lastDepartmentTableImport}. This is an upload timestamp, not a live availability check or proof of complete source coverage.`);
  }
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

  return { plan, sources, coverage: unknownPlanningCoverage(requests, rooms), generatedAt: new Date().toISOString(), ...(teachingEvidence.length ? { teachingEvidence } : {}), ...(historicalEvidence.length ? { historicalEvidence } : {}) };
}
