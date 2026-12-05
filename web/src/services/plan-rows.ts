// The planner's rows, with each meeting's problems and how it compares with 25Live. Used by the
// Planner page and the spreadsheet's Plan tab.
import { getSchedule } from "@/lib/schedule-data";
import { planDifferences, readLive, type PlanDifference, type PlanSlot, type PlanStatus } from "@/lib/plan";
import { findConflicts, formatDays, type Weekday } from "@/lib/scheduling";
import { courseLabel } from "./labels";
import { campusKey, slotOf } from "./planner";

export interface PlanRow {
  id: string;
  term: string;
  code: string;
  section: string;
  title: string;
  instructor: string | null;
  enrollment: number;
  roomId: string | null;
  /** Pre-assigned campus classroom outside our buildings, when there is one. */
  campusRoom: string | null;
  capacity: number | null;
  planned: PlanSlot;
  days: Weekday[];
  meetingDates: string[];
  excludedDates: string[];
  source: "LOCAL" | "TWENTYFIVE_LIVE" | "GOOGLE_CALENDAR" | "DEPARTMENT_TABLE";
  status: PlanStatus;
  note: string | null;
  requestedAt: string | null;
  updatedAt: Date;
  /** 25Live's version, if it has this meeting. */
  live: PlanSlot | null;
  differences: PlanDifference[];
  /** True when only the plan has it: deleting is allowed. */
  planOnly: boolean;
  problems: string[];
  /** "conflict" wins over "capacity", like the calendars. */
  problem: "conflict" | "capacity" | null;
}

export async function loadPlanRows(term?: string): Promise<PlanRow[]> {
  const { meetings, conflicts, capacityIssues, calendarMismatches } = await getSchedule(term);
  const problems = new Map<string, string[]>();
  const add = (id: string, text: string) => {
    const list = problems.get(id) ?? [];
    if (!list.includes(text)) list.push(text);
    problems.set(id, list);
  };
  for (const c of conflicts) {
    add(c.meetingId, `Overlaps ${c.otherLabel} in ${c.roomName}`);
    add(c.otherMeetingId, `Overlaps ${c.label} in ${c.roomName}`);
  }
  // Sections sharing a pre-assigned campus room: we only know about our own, so only those can clash.
  const inCampusRooms = meetings.filter((m) => !m.roomId && m.campusRoom).map((m) => ({ ...m, roomId: campusKey(m.campusRoom!) }));
  const label = new Map(meetings.map((m) => [m.id, courseLabel(m.course)]));
  const campusConflicts = findConflicts(inCampusRooms);
  for (const c of campusConflicts) {
    const room = meetings.find((m) => m.id === c.meetingId)!.campusRoom;
    add(c.meetingId, `Overlaps ${label.get(c.otherMeetingId)} in ${room}`);
    add(c.otherMeetingId, `Overlaps ${label.get(c.meetingId)} in ${room}`);
  }
  const conflictIds = new Set([...conflicts, ...campusConflicts].flatMap((c) => [c.meetingId, c.otherMeetingId]));
  for (const m of calendarMismatches) {
    add(m.meetingId, `Google Calendar has it ${formatDays(m.calendarDays)} ${m.calendarTime} in ${m.calendarRoom}`);
  }
  for (const c of capacityIssues) add(c.meetingId, `Cap ${c.expectedEnrollment}, ${c.roomName} seats ${c.capacity}`);

  const capacityIds = new Set(capacityIssues.map((c) => c.meetingId));
  return meetings.map((m) => {
    const planned = slotOf(m);
    const live = readLive(m.live);
    return {
      id: m.id,
      term: m.course.term,
      code: m.course.code,
      section: m.course.section,
      title: m.course.title,
      instructor: m.course.instructorName,
      enrollment: m.course.expectedEnrollment,
      roomId: m.roomId,
      campusRoom: m.roomId ? null : m.campusRoom,
      capacity: m.room?.capacity ?? null,
      planned,
      days: m.days,
      meetingDates: m.meetingDates,
      excludedDates: m.excludedDates,
      source: m.source,
      status: m.planStatus,
      note: m.planNote,
      requestedAt: m.requestedAt?.toISOString() ?? null,
      updatedAt: m.updatedAt,
      live,
      differences: planDifferences(planned, live),
      planOnly: !m.externalId && !live,
      // No room is not a problem: the Registrar assigns campus classrooms.
      problems: problems.get(m.id) ?? [],
      problem: conflictIds.has(m.id) ? "conflict" : capacityIds.has(m.id) ? "capacity" : null,
    };
  });
}
