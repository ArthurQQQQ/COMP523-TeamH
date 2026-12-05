import type { SemesterRequest } from "./semester-planner";

export interface PlanningCoverage {
  requestId: string;
  roomId: string;
  roomName: string;
  from: string;
  to: string;
  status: "unknown";
  reason: string;
}

/** Existing sync records do not establish room/date coverage. Never infer it from empty bookings. */
export function unknownPlanningCoverage(
  requests: SemesterRequest[],
  rooms: { id: string; name: string }[],
): PlanningCoverage[] {
  return requests.flatMap((request) => rooms.map((room) => ({
    requestId: request.id,
    roomId: room.id,
    roomName: room.name,
    from: request.startDate,
    to: request.endDate,
    status: "unknown" as const,
    reason: "No verified source coverage is recorded for this room and date range. Current availability is unknown.",
  })));
}
