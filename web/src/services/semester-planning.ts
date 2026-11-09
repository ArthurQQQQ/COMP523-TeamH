import { integrationMode, type IntegrationMode } from "@/integrations/types";
import { twentyFiveLiveMode } from "@/integrations/twentyfive-live";
import { unknownPlanningCoverage, type PlanningCoverage } from "@/lib/planning-provenance";
import { prisma } from "@/lib/prisma";
import { planSemester, type PlannerBusySlot, type SemesterPlan, type SemesterRequest } from "@/lib/semester-planner";
import { toDateString } from "@/lib/scheduling";
import { courseLabel } from "./labels";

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
export async function previewSemesterPlan(requests: SemesterRequest[]): Promise<SemesterPreview> {
  const [rooms, meetings, reservations, syncs] = await Promise.all([
    prisma.room.findMany({ orderBy: { name: "asc" } }),
    prisma.meeting.findMany({ include: { course: true } }),
    prisma.roomReservation.findMany({ where: { status: "ACTIVE" } }),
    prisma.syncRun.findMany({
      where: { status: "SUCCESS" },
      orderBy: { finishedAt: "desc" },
      distinct: ["system"],
    }),
  ]);
  // Keep all active occupancies. The existing mirror filter matches course names/times without
  // matching the full date/day coverage, which can hide a booking in a different semester.
  // Duplicate intervals do not affect feasibility; dropping a real interval would.
  const occupants = [
    ...meetings.map((meeting) => ({ ...meeting, label: courseLabel(meeting.course) })),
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
    });
    busyByRoom[occupant.roomId] = slots;
  }

  const plan = planSemester({
    requests,
    rooms: rooms.map(({ id, name, capacity, category }) => ({ id, name, capacity, category })),
    busyByRoom,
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
