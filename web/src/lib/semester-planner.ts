import { EMPTY_QUERY, roomAvailability, type BusySlot } from "./room-search";
import { normalizeRoomName, WEEKDAYS, type Weekday } from "./scheduling";

export interface SemesterRequest {
  id: string;
  title: string;
  enrollment: number;
  days: Weekday[];
  startMinute: number;
  endMinute: number;
  /** Inclusive ISO calendar dates, interpreted as local meeting dates. */
  startDate: string;
  endDate: string;
  preferredBuilding?: string;
  /** Explicit local calendar dates on which this course does not meet. */
  excludedDates?: string[];
}

export interface PlannerRoom {
  id: string;
  name: string;
  capacity: number;
  category?: string | null;
}

export interface PlannerBusySlot extends BusySlot {
  id?: string;
}

export interface SemesterPlanInput {
  requests: SemesterRequest[];
  rooms: PlannerRoom[];
  /** Occupancies from the loaded schedule; an omitted key has no loaded occupancies. */
  busyByRoom: Record<string, PlannerBusySlot[]>;
}

export interface SemesterAssignment {
  request: SemesterRequest;
  room: PlannerRoom;
  datesChecked: number;
  reasons: string[];
  /** Alternatives that also fit around all other assignments in this draft. */
  alternativeRoomIds: string[];
}

export interface SemesterUnassigned {
  request: SemesterRequest;
  reasons: string[];
}

export interface SemesterPlan {
  status: "DRAFT";
  assignments: SemesterAssignment[];
  unassigned: SemesterUnassigned[];
  warnings: string[];
  summary: { requested: number; proposed: number; unassigned: number };
  checkedAgainst: "loaded-schedule";
  requiresLiveRecheck: true;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ALL_DAY = { start: 0, end: 1440 };
const MAX_REQUESTS = 100;
const MAX_DAYS = 366;
const JS_WEEKDAYS: Weekday[] = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function calendarDate(value: string, label: string): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${label} must be an ISO date (YYYY-MM-DD).`);
  }
  const time = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new Error(`${label} is not a valid calendar date.`);
  }
  return time;
}

function dateRange(startDate: string, endDate: string, label: string): { start: number; end: number } {
  const start = calendarDate(startDate, `${label} startDate`);
  const end = calendarDate(endDate, `${label} endDate`);
  if (end < start) throw new Error(`${label} endDate must not precede startDate.`);
  return { start, end };
}

function validateTime(start: number, end: number, label: string): void {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end > 1440 || start >= end) {
    throw new Error(`${label} needs integer minutes with 0 <= startMinute < endMinute <= 1440.`);
  }
}

function cleanDays(days: Weekday[], label: string): Weekday[] {
  if (!Array.isArray(days) || !days.length || days.some((day) => !WEEKDAYS.includes(day))) {
    throw new Error(`${label} needs at least one valid weekday (MON through SUN).`);
  }
  return WEEKDAYS.filter((day) => days.includes(day));
}

function matchingDates(request: SemesterRequest): number {
  const { start, end } = dateRange(request.startDate, request.endDate, `Request "${request.id}"`);
  let count = 0;
  for (let time = start; time <= end; time += DAY_MS) {
    if (request.days.includes(JS_WEEKDAYS[new Date(time).getUTCDay()])) count++;
  }
  return count;
}

function validateExcludedDates(dates: string[] | undefined, days: Weekday[], start: number, end: number, label: string): string[] | undefined {
  if (dates === undefined) return undefined;
  if (!Array.isArray(dates) || dates.length > MAX_DAYS) {
    throw new Error(`${label} needs excludedDates as a list of at most ${MAX_DAYS} dates.`);
  }
  const excluded = new Set<string>();
  for (const date of dates) {
    const time = calendarDate(date, `${label} excluded date`);
    if (time < start || time > end) throw new Error(`${label} excluded date ${date} is outside the date range.`);
    if (!days.includes(JS_WEEKDAYS[new Date(time).getUTCDay()])) {
      throw new Error(`${label} excluded date ${date} does not match the meeting days.`);
    }
    if (excluded.has(date)) throw new Error(`${label} has duplicate excluded date ${date}.`);
    excluded.add(date);
  }
  return excluded.size ? [...excluded].sort(compareText) : undefined;
}

/** Validate and copy requests without changing the caller's objects. Shared by CSV import. */
export function validateSemesterRequests(requests: SemesterRequest[]): SemesterRequest[] {
  if (!Array.isArray(requests)) throw new Error("requests must be an array.");
  if (requests.length > MAX_REQUESTS) throw new Error(`A draft supports at most ${MAX_REQUESTS} requests.`);
  const ids = new Set<string>();
  return requests.map((request, index) => {
    if (!request || typeof request !== "object") throw new Error(`Request ${index + 1} must be an object.`);
    if (typeof request.id !== "string" || !request.id.trim()) throw new Error(`Request ${index + 1} needs an id.`);
    const id = request.id.trim();
    if (ids.has(id)) throw new Error(`Duplicate request id "${id}".`);
    ids.add(id);
    const label = `Request "${id}"`;
    if (typeof request.title !== "string" || !request.title.trim()) throw new Error(`${label} needs a title.`);
    if (!Number.isSafeInteger(request.enrollment) || request.enrollment <= 0) {
      throw new Error(`${label} enrollment must be a positive integer.`);
    }
    validateTime(request.startMinute, request.endMinute, label);
    const { start, end } = dateRange(request.startDate, request.endDate, label);
    if ((end - start) / DAY_MS + 1 > MAX_DAYS) {
      throw new Error(`${label} date range must span at most ${MAX_DAYS} days, including both endpoints.`);
    }
    if (request.preferredBuilding !== undefined && typeof request.preferredBuilding !== "string") {
      throw new Error(`${label} preferredBuilding must be text.`);
    }
    const days = cleanDays(request.days, label);
    const excludedDates = validateExcludedDates(request.excludedDates, days, start, end, label);
    const cleaned: SemesterRequest = {
      id,
      title: request.title.trim(),
      enrollment: request.enrollment,
      days,
      startMinute: request.startMinute,
      endMinute: request.endMinute,
      startDate: request.startDate,
      endDate: request.endDate,
      preferredBuilding: request.preferredBuilding?.trim() || undefined,
      ...(excludedDates ? { excludedDates } : {}),
    };
    const meetingCount = matchingDates(cleaned);
    if (meetingCount === 0) throw new Error(`${label} has no matching meeting dates in its date range.`);
    if (meetingCount === excludedDates?.length) throw new Error(`${label} has no meeting dates remaining after exclusions.`);
    return cleaned;
  });
}

function normalizeRooms(rooms: PlannerRoom[]): PlannerRoom[] {
  if (!Array.isArray(rooms)) throw new Error("rooms must be an array.");
  const ids = new Set<string>();
  return rooms.map((room, index) => {
    if (!room || typeof room.id !== "string" || !room.id.trim() || typeof room.name !== "string" || !room.name.trim()) {
      throw new Error(`Room ${index + 1} needs an id and name.`);
    }
    const id = room.id.trim();
    if (room.id !== id) throw new Error(`Room "${id}" id must not contain surrounding whitespace.`);
    if (ids.has(id)) throw new Error(`Duplicate room id "${id}".`);
    ids.add(id);
    if (!Number.isSafeInteger(room.capacity) || room.capacity < 0) {
      throw new Error(`Room "${id}" capacity must be a non-negative integer.`);
    }
    if (room.category !== undefined && room.category !== null && typeof room.category !== "string") {
      throw new Error(`Room "${id}" category must be text or null.`);
    }
    return { id, name: room.name.trim(), capacity: room.capacity, category: room.category };
  });
}

function copyBusy(slots: PlannerBusySlot[], roomId: string): PlannerBusySlot[] {
  if (!Array.isArray(slots)) throw new Error(`Loaded schedule for room "${roomId}" must be an array.`);
  return slots.map((slot, index) => {
    const label = `Loaded occupancy ${index + 1} for room "${roomId}"`;
    if (!slot || typeof slot.label !== "string") throw new Error(`${label} needs a label.`);
    validateTime(slot.startMinute, slot.endMinute, label);
    const { start, end } = dateRange(slot.startDate, slot.endDate, label);
    const days = cleanDays(slot.days, label);
    const excludedDates = validateExcludedDates(slot.excludedDates, days, start, end, label);
    return { ...slot, label: slot.label.trim() || "Existing occupancy", days, excludedDates };
  });
}

function preferredPrefix(building: string): string {
  const value = normalizeRoomName(building);
  if (["BROOKS", "BROOKSBUILDING", "FREDBROOKS", "FREDBROOKSBUILDING"].includes(value)) return "FB";
  if (["SITTERSON", "SITTERSONHALL"].includes(value)) return "SN";
  return value;
}

function prefers(room: PlannerRoom, request: SemesterRequest): boolean {
  return Boolean(request.preferredBuilding && normalizeRoomName(room.name).startsWith(preferredPrefix(request.preferredBuilding)));
}

function rankRooms(request: SemesterRequest, rooms: PlannerRoom[]): PlannerRoom[] {
  return [...rooms].sort((a, b) =>
    Number(prefers(b, request)) - Number(prefers(a, request)) ||
    a.capacity - b.capacity ||
    compareText(a.name, b.name) ||
    compareText(a.id, b.id),
  );
}

function availability(request: SemesterRequest, slots: PlannerBusySlot[]) {
  return roomAvailability(
    slots,
    { ...EMPTY_QUERY, days: request.days, startMinute: request.startMinute, duration: request.endMinute - request.startMinute },
    { from: request.startDate, to: request.endDate, excludedDates: request.excludedDates },
    ALL_DAY,
  )!;
}

/**
 * Produce an explainable draft against supplied occupancies only. No I/O, bookings or approvals.
 * Repeatedly choose the most constrained request, then prefer its building and smallest fitting room.
 */
export function planSemester(input: SemesterPlanInput): SemesterPlan {
  if (!input || typeof input !== "object") throw new Error("A semester planning input is required.");
  const requests = validateSemesterRequests(input.requests);
  const rooms = normalizeRooms(input.rooms);
  if (!input.busyByRoom || typeof input.busyByRoom !== "object" || Array.isArray(input.busyByRoom)) {
    throw new Error("busyByRoom must contain the loaded room schedules.");
  }
  const busy = new Map<string, PlannerBusySlot[]>();
  for (const room of rooms) {
    const slots = Object.prototype.hasOwnProperty.call(input.busyByRoom, room.id) ? input.busyByRoom[room.id] : [];
    busy.set(room.id, copyBusy(slots, room.id));
  }

  const pending = requests.map((request) => ({
    request,
    candidates: rankRooms(request, rooms.filter((room) => room.capacity >= request.enrollment && availability(request, busy.get(room.id)!).fits)),
  }));
  const assignments: SemesterAssignment[] = [];
  const unassigned: SemesterUnassigned[] = [];

  while (pending.length) {
    pending.sort((a, b) => a.candidates.length - b.candidates.length || compareText(a.request.id, b.request.id));
    const { request, candidates } = pending.shift()!;
    const room = candidates[0];
    const skipped = request.excludedDates?.length ?? 0;
    const exclusionNotes = skipped ? [`Skipped ${skipped} meeting date${skipped === 1 ? "" : "s"} specified in the course CSV.`] : [];
    if (!room) {
      const fitting = rankRooms(request, rooms.filter((candidate) => candidate.capacity >= request.enrollment));
      const reasons = !rooms.length
        ? ["No rooms were supplied."]
        : !fitting.length
          ? [`No supplied room has capacity for ${request.enrollment} students.`]
          : [
            "No room fits every requested meeting date around the loaded schedule and other draft assignments.",
            ...fitting.map((candidate) => {
              const result = availability(request, busy.get(candidate.id)!);
              return `${candidate.name}: overlaps ${result.blockers.join(", ") || "an existing occupancy"}.`;
            }),
          ];
      unassigned.push({ request, reasons: [...reasons, ...exclusionNotes] });
      continue;
    }

    const checked = availability(request, busy.get(room.id)!);
    assignments.push({
      request,
      room: { ...room },
      datesChecked: checked.dates,
      reasons: [
        `${room.name} has ${room.capacity} seats for ${request.enrollment} students.`,
        `No overlap was found on ${checked.dates} meeting date${checked.dates === 1 ? "" : "s"} in the loaded schedule and this draft.`,
        ...exclusionNotes,
        ...(request.preferredBuilding
          ? [prefers(room, request) ? `Matches preferred building ${request.preferredBuilding}.` : `No feasible room matches preferred building ${request.preferredBuilding}; used another building.`]
          : []),
        "Selected the smallest fitting room after applying the building preference.",
      ],
      alternativeRoomIds: [],
    });
    const proposed: PlannerBusySlot = {
      id: request.id,
      label: `Draft ${request.id}: ${request.title}`,
      days: [...request.days],
      startMinute: request.startMinute,
      endMinute: request.endMinute,
      startDate: request.startDate,
      endDate: request.endDate,
      excludedDates: request.excludedDates,
    };
    busy.get(room.id)!.push(proposed);

    // An added proposal can only remove this room from another request's candidate set.
    for (const entry of pending) {
      entry.candidates = entry.candidates.filter((candidate) => candidate.id !== room.id || availability(entry.request, [proposed]).fits);
    }
  }

  // Alternatives must remain safe around the whole completed draft, not just its first assignment.
  for (const assignment of assignments) {
    assignment.alternativeRoomIds = rankRooms(assignment.request, rooms.filter((room) =>
      room.id !== assignment.room.id && room.capacity >= assignment.request.enrollment &&
      availability(assignment.request, busy.get(room.id)!).fits,
    )).map((room) => room.id);
  }

  assignments.sort((a, b) => compareText(a.request.id, b.request.id));
  unassigned.sort((a, b) => compareText(a.request.id, b.request.id));
  return {
    status: "DRAFT",
    assignments,
    unassigned,
    warnings: [
      "Checked against the loaded schedule only; no live availability recheck was performed.",
      "Review room capacities, access rules and approvals before booking. This draft creates no reservations.",
      "This deterministic greedy proposal is not guaranteed to find a complete or optimal arrangement.",
    ],
    summary: { requested: requests.length, proposed: assignments.length, unassigned: unassigned.length },
    checkedAgainst: "loaded-schedule",
    requiresLiveRecheck: true,
  };
}
