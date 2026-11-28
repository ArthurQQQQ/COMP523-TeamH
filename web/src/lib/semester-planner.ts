import type { BusySlot } from "./room-search";
import { meetingDatesFor, normalizeRoomName, WEEKDAYS, type Weekday } from "./scheduling";
import { historyFactIdentity, normalizeHistoryCourseCode } from "./course-history-identity";
import { normalizeHistoricalInstructorName } from "./historical-evidence";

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
  term?: string;
  classNumber?: string;
  instructorId?: string;
  courseCode?: string;
  courseTopic?: string;
  instructorName?: string;
  preferredRoomIds?: string[];
  requiredFeatures?: string[];
  /** Explicit local calendar dates on which this course does not meet. */
  excludedDates?: string[];
}

export interface PlannerRoom {
  id: string;
  name: string;
  capacity: number;
  category?: string | null;
  building?: string | null;
  location?: string | null;
  features?: string[];
}

export interface PlannerBusySlot extends BusySlot {
  id?: string;
  term?: string;
  classNumber?: string;
  instructorId?: string;
  instructorName?: string;
  meetingDates?: string[];
}

export type AllocationPolicy = "balanced" | "continuity" | "teaching-continuity" | "historical-evidence";
export interface PlannerInstructor {
  id: string;
  name: string;
  preferredRoomIds: string[];
  preferredBuilding?: string | null;
  requiredFeatures: string[];
  historyMisses?: number;
}
export interface PlannerHistory {
  instructorId: string;
  roomId: string;
  term: string;
  courseLabel: string;
  classNumber?: string | null;
  courseCode?: string | null;
  courseTopic?: string | null;
  identityKey?: string | null;
  preferenceSatisfied?: boolean | null;
  recordedAt?: Date | string;
}
export interface InstructorOutcome {
  instructorId: string;
  name: string;
  requested: number;
  assigned: number;
  preferencesMet: number;
  preferenceMisses: number;
  historyMisses: number;
  hasPreferences: boolean;
}
export interface PlanMetrics {
  assigned: number;
  worstInstructorMisses: number;
  totalPreferenceMisses: number;
  continuityChanges: number;
  wastedSeats: number;
  verifiedTeachingRoomMisses?: number;
  publishedTeachingRoomMisses?: number;
}

export interface SemesterPlanInput {
  requests: SemesterRequest[];
  rooms: PlannerRoom[];
  /** Occupancies from the loaded schedule; an omitted key has no loaded occupancies. */
  busyByRoom: Record<string, PlannerBusySlot[]>;
  instructorBusy?: PlannerBusySlot[];
  instructors?: PlannerInstructor[];
  history?: PlannerHistory[];
  policy?: AllocationPolicy;
  /** Deterministic exploration budget. A reached budget keeps the best valid draft. */
  maxSearchNodes?: number;
  /** Internal, server-verified meeting IDs selected from the stored catalogue. Never a CSV field. */
  releasedMeetingIds?: string[];
  /** Server-derived, verified prior rooms for this same course. Never accepted from CSV or model arguments. */
  verifiedTeachingRooms?: Record<string, string[]>;
  /** Server-derived PENDING published same-course rooms. Advisory only under historical-evidence. */
  publishedTeachingRooms?: Record<string, string[]>;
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
  policy?: AllocationPolicy;
  metrics?: PlanMetrics;
  instructorOutcomes?: InstructorOutcome[];
  search?: { explored: number; limitReached: boolean; optimal: boolean };
}

const DAY_MS = 24 * 60 * 60 * 1000;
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
  const identities = new Set<string>();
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
    for (const field of ["term", "classNumber", "instructorId"] as const) {
      if (request[field] !== undefined && (typeof request[field] !== "string" || !request[field]!.trim() || request[field]!.length > 120)) {
        throw new Error(`${label} ${field} must be non-empty text of at most 120 characters.`);
      }
    }
    for (const field of ["courseCode", "courseTopic", "instructorName"] as const) {
      if (request[field] !== undefined && (typeof request[field] !== "string" || !request[field]!.trim() || request[field]!.length > 300)) {
        throw new Error(`${label} ${field} must be non-empty text of at most 300 characters.`);
      }
    }
    const courseCode = request.courseCode === undefined ? undefined : normalizeHistoryCourseCode(request.courseCode);
    if (courseCode === null) throw new Error(`${label} courseCode must identify one course, such as COMP 541.`);
    if (request.classNumber && (!/^\d{1,12}$/.test(request.classNumber) || !request.term)) {
      throw new Error(`${label} classNumber needs 1–12 digits and an explicit term.`);
    }
    if (request.term && !/^[A-Za-z0-9_-]+$/.test(request.term)) throw new Error(`${label} term contains invalid characters.`);
    if (request.term && request.classNumber) {
      const identity = `${request.term}:${request.classNumber}`;
      if (identities.has(identity)) throw new Error(`${label} duplicates term and Class Number ${identity}.`);
      identities.add(identity);
    }
    const preferredRoomIds = cleanList(request.preferredRoomIds, `${label} preferredRoomIds`);
    const requiredFeatures = cleanList(request.requiredFeatures, `${label} requiredFeatures`);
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
      ...(request.term ? { term: request.term.trim() } : {}),
      ...(request.classNumber ? { classNumber: request.classNumber } : {}),
      ...(request.instructorId ? { instructorId: request.instructorId.trim() } : {}),
      ...(courseCode ? { courseCode } : {}),
      ...(request.courseTopic ? { courseTopic: request.courseTopic.trim() } : {}),
      ...(request.instructorName ? { instructorName: request.instructorName.trim() } : {}),
      ...(preferredRoomIds?.length ? { preferredRoomIds } : {}),
      ...(requiredFeatures?.length ? { requiredFeatures } : {}),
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
    return { ...room, id, name: room.name.trim(), capacity: room.capacity, features: cleanList(room.features, `Room "${id}" features`) ?? [] };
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
    if (slot.meetingDates !== undefined && (!Array.isArray(slot.meetingDates) || slot.meetingDates.some((date) => {
      const time = calendarDate(date, `${label} meeting date`);
      return time < start || time > end;
    }))) throw new Error(`${label} has invalid exact meeting dates.`);
    return { ...slot, label: slot.label.trim() || "Existing occupancy", days, excludedDates, meetingDates: slot.meetingDates ? [...slot.meetingDates] : undefined };
  });
}

function preferredPrefix(building: string): string {
  const value = normalizeRoomName(building);
  if (["BROOKS", "BROOKSBUILDING", "FREDBROOKS", "FREDBROOKSBUILDING"].includes(value)) return "FB";
  if (["SITTERSON", "SITTERSONHALL"].includes(value)) return "SN";
  return value;
}

function cleanList(value: string[] | undefined, label: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 100 || value.some((item) => typeof item !== "string" || !item.trim() || item.length > 120)) {
    throw new Error(`${label} must contain at most 100 non-empty text values.`);
  }
  return [...new Set(value.map((item) => item.trim()))].sort(compareText);
}

function featureKey(feature: string): string {
  return feature.trim().toLowerCase();
}

function termsBefore(a: string, b: string): boolean {
  const ordinal = (term: string) => {
    const match = /^(\d{4})(SP|SU|FA)$/.exec(term);
    return match ? Number(match[1]) * 3 + ["SP", "SU", "FA"].indexOf(match[2]) : null;
  };
  const first = ordinal(a);
  const second = ordinal(b);
  return first !== null && second !== null && first < second;
}

function historicalFacts(history: PlannerHistory[]): { entries: PlannerHistory[]; warnings: string[] } {
  const grouped = new Map<string, PlannerHistory[]>();
  for (const entry of history) {
    const key = JSON.stringify([entry.instructorId, historyFactIdentity(entry)]);
    const group = grouped.get(key) ?? [];
    group.push(entry);
    grouped.set(key, group);
  }
  const timestamp = (entry: PlannerHistory) => entry.recordedAt instanceof Date ? entry.recordedAt.getTime() : typeof entry.recordedAt === "string" ? Date.parse(entry.recordedAt) : NaN;
  const entries: PlannerHistory[] = [];
  let duplicate = false;
  let ambiguous = false;
  for (const group of grouped.values()) {
    duplicate ||= group.length > 1;
    const times = group.map(timestamp);
    // Missing timestamps cannot establish which of two contradictory records
    // is the correction. A unique, verifiably latest fact takes precedence.
    const latestTime = times.reduce((latest, time) => Math.max(latest, time), -Infinity);
    const newest = times.every(Number.isFinite) ? group.filter((_entry, index) => times[index] === latestTime) : group;
    const first = newest[0];
    if (newest.some((entry) => (entry.preferenceSatisfied ?? null) !== (first.preferenceSatisfied ?? null) || entry.roomId !== first.roomId)) {
      ambiguous = true;
      continue;
    }
    entries.push(first);
  }
  return { entries, warnings: [
    ...(duplicate ? ["Duplicate assignment-history facts were consolidated by instructor, term and course; only the latest verifiable record is used."] : []),
    ...(ambiguous ? ["Conflicting assignment-history facts without a unique latest record were excluded from preference and continuity scoring."] : []),
  ] };
}

/** Produces a bounded, deterministic allocation with explicit preferences and source evidence. */
export function planSemester(input: SemesterPlanInput): SemesterPlan {
  if (!input || typeof input !== "object") throw new Error("A semester planning input is required.");
  const requests = validateSemesterRequests(input.requests);
  const rooms = normalizeRooms(input.rooms).sort((a, b) => compareText(a.name, b.name) || compareText(a.id, b.id));
  if (!input.busyByRoom || typeof input.busyByRoom !== "object" || Array.isArray(input.busyByRoom)) throw new Error("busyByRoom must contain the loaded room schedules.");
  const policy = input.policy ?? "balanced";
  if (policy !== "balanced" && policy !== "continuity" && policy !== "teaching-continuity" && policy !== "historical-evidence") throw new Error("Unknown allocation policy.");
  const maxNodes = input.maxSearchNodes ?? 20_000;
  if (!Number.isSafeInteger(maxNodes) || maxNodes < 1 || maxNodes > 100_000) throw new Error("maxSearchNodes must be between 1 and 100000.");
  const profiles = new Map((input.instructors ?? []).map((profile) => [profile.id, profile]));
  if (profiles.size !== (input.instructors ?? []).length) throw new Error("Duplicate instructor profile IDs.");
  for (const profile of profiles.values()) {
    cleanList(profile.preferredRoomIds, `Instructor ${profile.id} preferredRoomIds`);
    cleanList(profile.requiredFeatures, `Instructor ${profile.id} requiredFeatures`);
    if (profile.historyMisses !== undefined && (!Number.isSafeInteger(profile.historyMisses) || profile.historyMisses < 0)) throw new Error("Instructor historyMisses must be a non-negative integer.");
  }
  const history = historicalFacts(input.history ?? []);
  const sameInstructor = (first: { instructorId?: string; instructorName?: string }, second: { instructorId?: string; instructorName?: string }) => {
    if (first.instructorId && second.instructorId) return first.instructorId === second.instructorId;
    const firstName = normalizeHistoricalInstructorName(first.instructorName ?? (first.instructorId ? profiles.get(first.instructorId)?.name : "") ?? "");
    const secondName = normalizeHistoricalInstructorName(second.instructorName ?? (second.instructorId ? profiles.get(second.instructorId)?.name : "") ?? "");
    return Boolean(firstName && firstName === secondName);
  };
  const verifiedTeachingRooms = requests.map((request) => new Set(cleanList(input.verifiedTeachingRooms?.[request.id], `Verified history for ${request.id}`) ?? []));
  const publishedTeachingRooms = requests.map((request) => new Set(policy === "historical-evidence" ? cleanList(input.publishedTeachingRooms?.[request.id], `Published history for ${request.id}`) ?? [] : []));
  // Only an explicit, term-scoped Class Number permits a draft to replace a
  // current class. Display titles and caller request IDs never release occupancy.
  const identities = new Set(requests.filter((request) => request.term && request.classNumber).map((request) => `${request.term}:${request.classNumber}`));
  const releasedIds = new Set(input.releasedMeetingIds ?? []);
  const isReplanned = (slot: PlannerBusySlot) => Boolean((slot.id && releasedIds.has(slot.id)) || (slot.term && slot.classNumber && identities.has(`${slot.term}:${slot.classNumber}`)));
  const busyByRoom = new Map(rooms.map((room) => [room.id, copyBusy(input.busyByRoom[room.id] ?? [], room.id).filter((slot) => !isReplanned(slot))]));
  const instructorBusy = copyBusy(input.instructorBusy ?? [], "instructors").filter((slot) => !isReplanned(slot));
  const dateCache = new WeakMap<object, Set<string>>();
  const dates = (slot: SemesterRequest | PlannerBusySlot) => {
    if (!dateCache.has(slot)) dateCache.set(slot, new Set(meetingDatesFor(slot)));
    return dateCache.get(slot)!;
  };
  const overlaps = (a: SemesterRequest | PlannerBusySlot, b: SemesterRequest | PlannerBusySlot) => {
    if (a.startMinute >= b.endMinute || b.startMinute >= a.endMinute) return false;
    const other = dates(b);
    return [...dates(a)].some((date) => other.has(date));
  };
  const preferences = requests.map((request) => {
    const profile = request.instructorId ? profiles.get(request.instructorId) : undefined;
    const preferredRooms = request.preferredRoomIds?.length ? request.preferredRoomIds : profile?.preferredRoomIds ?? [];
    const building = request.preferredBuilding ?? profile?.preferredBuilding;
    const features = [...new Set([...(request.requiredFeatures ?? []), ...(profile?.requiredFeatures ?? [])].map(featureKey))];
    // History supports continuity and explicit unmet-preference totals. It never
    // creates a preferred-room list for a teacher who has not supplied one.
    const prior = history.entries.filter((entry) => request.instructorId === entry.instructorId && request.term && termsBefore(entry.term, request.term));
    const previousRooms = new Set(prior.map((entry) => entry.roomId));
    for (const [roomId, slots] of Object.entries(input.busyByRoom)) {
      if (slots.some((slot) => (slot.id === request.id && releasedIds.has(request.id)) || (request.term && request.classNumber && slot.term === request.term && slot.classNumber === request.classNumber))) previousRooms.add(roomId);
    }
    return { preferredRooms, building, features, previousRooms, priorMisses: (profile?.historyMisses ?? 0) + prior.filter((entry) => entry.preferenceSatisfied === false).length };
  });
  const preferenceMet = (index: number, room: PlannerRoom) => {
    const preference = preferences[index];
    const roomMatch = !preference.preferredRooms.length || preference.preferredRooms.includes(room.id);
    const buildingMatch = !preference.building || normalizeRoomName(room.building ?? room.name).startsWith(preferredPrefix(preference.building)) || normalizeRoomName(room.name).startsWith(preferredPrefix(preference.building));
    return roomMatch && buildingMatch;
  };
  const hasPreferences = (index: number) => Boolean(preferences[index].preferredRooms.length || preferences[index].building);
  const roomFeatures = new Map(rooms.map((room) => [room.id, new Set(room.features?.map(featureKey))]));
  const eligible = (index: number, room: PlannerRoom) => room.capacity >= requests[index].enrollment &&
    (!room.category || room.category === "Classroom") && preferences[index].features.every((feature) => roomFeatures.get(room.id)!.has(feature));
  const loadedBlockers = requests.map((request) => rooms.map((room) => busyByRoom.get(room.id)!.filter((slot) => overlaps(request, slot))));
  const teacherBlockers = requests.map((request) => instructorBusy.filter((slot) => sameInstructor(request, slot) && overlaps(request, slot)));
  const candidates = requests.map((_request, index) => rooms.map((_room, roomIndex) => roomIndex).filter((roomIndex) => eligible(index, rooms[roomIndex]) && !loadedBlockers[index][roomIndex].length && !teacherBlockers[index].length).sort((a, b) =>
    Number(preferenceMet(index, rooms[b])) - Number(preferenceMet(index, rooms[a])) ||
    Number(preferences[index].previousRooms.has(rooms[b].id)) - Number(preferences[index].previousRooms.has(rooms[a].id)) ||
    rooms[a].capacity - rooms[b].capacity || compareText(rooms[a].name, rooms[b].name) || compareText(rooms[a].id, rooms[b].id)));
  const conflict = requests.map((request) => requests.map((other) => overlaps(request, other)));
  const compatible = (index: number, roomIndex: number, selections: number[]) => selections.every((selected, otherIndex) => selected < 0 || otherIndex === index || !conflict[index][otherIndex] ||
    (selected !== roomIndex && !sameInstructor(requests[index], requests[otherIndex])));
  const outcomes = (selections: number[]): InstructorOutcome[] => {
    const result = new Map<string, InstructorOutcome>();
    requests.forEach((request, index) => {
      if (!request.instructorId) return;
      const current = result.get(request.instructorId) ?? { instructorId: request.instructorId, name: profiles.get(request.instructorId)?.name ?? request.instructorId, requested: 0, assigned: 0, preferencesMet: 0, preferenceMisses: 0, historyMisses: preferences[index].priorMisses, hasPreferences: false };
      current.requested++;
      current.assigned += Number(selections[index] >= 0);
      current.hasPreferences ||= hasPreferences(index);
      current.preferencesMet += Number(selections[index] >= 0 && hasPreferences(index) && preferenceMet(index, rooms[selections[index]]));
      current.preferenceMisses += Number(hasPreferences(index) && (selections[index] < 0 || !preferenceMet(index, rooms[selections[index]])));
      current.historyMisses = Math.max(current.historyMisses, preferences[index].priorMisses);
      result.set(request.instructorId, current);
    });
    return [...result.values()].sort((a, b) => compareText(a.instructorId, b.instructorId));
  };
  const metrics = (selections: number[]): PlanMetrics => {
    const dissatisfaction = new Map<string, number>();
    requests.forEach((request, index) => {
      if (!request.instructorId) return;
      // One course contributes at most one miss: an unassigned course is not
      // counted again merely because its instructor also recorded a preference.
      const missed = selections[index] < 0 || (hasPreferences(index) && !preferenceMet(index, rooms[selections[index]]));
      dissatisfaction.set(request.instructorId, (dissatisfaction.get(request.instructorId) ?? 0) + Number(missed));
    });
    return {
      assigned: selections.filter((selection) => selection >= 0).length,
      worstInstructorMisses: Math.max(0, ...outcomes(selections).map((item) => item.historyMisses + (dissatisfaction.get(item.instructorId) ?? 0))),
      totalPreferenceMisses: selections.reduce((total, selected, index) => total + Number(hasPreferences(index) && (selected < 0 || !preferenceMet(index, rooms[selected]))), 0),
      continuityChanges: selections.reduce((total, selected, index) => total + Number(selected >= 0 && preferences[index].previousRooms.size > 0 && !preferences[index].previousRooms.has(rooms[selected].id)), 0),
      wastedSeats: selections.reduce((total, selected, index) => total + (selected >= 0 ? rooms[selected].capacity - requests[index].enrollment : 0), 0),
      ...(policy === "teaching-continuity" || policy === "historical-evidence" ? { verifiedTeachingRoomMisses: selections.reduce((total, selected, index) => total + Number(verifiedTeachingRooms[index].size > 0 && (selected < 0 || !verifiedTeachingRooms[index].has(rooms[selected].id))), 0) } : {}),
      ...(policy === "historical-evidence" ? { publishedTeachingRoomMisses: selections.reduce((total, selected, index) => total + Number(publishedTeachingRooms[index].size > 0 && (selected < 0 || !publishedTeachingRooms[index].has(rooms[selected].id))), 0) } : {}),
    };
  };
  const score = (value: PlanMetrics) => policy === "balanced"
    ? [-value.assigned, value.worstInstructorMisses, value.totalPreferenceMisses, value.continuityChanges, value.wastedSeats]
    : policy === "historical-evidence"
      ? [-value.assigned, value.verifiedTeachingRoomMisses ?? 0, value.worstInstructorMisses, value.totalPreferenceMisses, value.publishedTeachingRoomMisses ?? 0, value.continuityChanges, value.wastedSeats]
    : policy === "teaching-continuity"
      ? [-value.assigned, value.verifiedTeachingRoomMisses ?? 0, value.worstInstructorMisses, value.totalPreferenceMisses, value.continuityChanges, value.wastedSeats]
      : [-value.assigned, value.continuityChanges, value.worstInstructorMisses, value.totalPreferenceMisses, value.wastedSeats];
  const better = (a: PlanMetrics, b: PlanMetrics) => {
    const first = score(a);
    const second = score(b);
    for (let index = 0; index < first.length; index++) if (first[index] !== second[index]) return first[index] < second[index];
    return false;
  };
  const order = requests.map((_request, index) => index).sort((a, b) => candidates[a].length - candidates[b].length || compareText(requests[a].id, requests[b].id));
  let best = requests.map(() => -1);
  for (const index of order) best[index] = candidates[index].find((roomIndex) => compatible(index, roomIndex, best)) ?? -1;
  let bestMetrics = metrics(best);
  const selected = requests.map(() => -1);
  let explored = 0;
  let limitReached = false;
  function search(depth: number, assigned: number) {
    if (explored >= maxNodes) { limitReached = true; return; }
    explored++;
    if (assigned + order.length - depth < bestMetrics.assigned) return;
    if (depth === order.length) {
      const current = metrics(selected);
      if (better(current, bestMetrics)) { best = [...selected]; bestMetrics = current; }
      return;
    }
    const index = order[depth];
    // Every feasible room and the unassigned branch are explored. The only
    // pruning bound uses assignment count, so completed traversal proves optimality.
    for (const roomIndex of [...candidates[index], -1]) {
      if (roomIndex >= 0 && !compatible(index, roomIndex, selected)) continue;
      selected[index] = roomIndex;
      search(depth + 1, assigned + Number(roomIndex >= 0));
      selected[index] = -1;
      if (limitReached) break;
    }
  }
  search(0, 0);
  const assignments: SemesterAssignment[] = [];
  const unassigned: SemesterUnassigned[] = [];
  requests.forEach((request, index) => {
    const selectedRoom = best[index];
    const skipped = request.excludedDates?.length ?? 0;
    const exclusionNotes = skipped ? [`Skipped ${skipped} meeting date${skipped === 1 ? "" : "s"} specified in the course CSV.`] : [];
    if (selectedRoom < 0) {
      const fitting = rooms.filter((room) => room.capacity >= request.enrollment);
      const reasons = !rooms.length ? ["No rooms were supplied."] : !fitting.length ? [`No supplied room has capacity for ${request.enrollment} students.`] : [
        "No room fits every requested meeting date around the loaded schedule and other draft assignments.",
        ...rooms.filter((room) => eligible(index, room)).map((room) => {
          const roomIndex = rooms.indexOf(room);
          const blockers = [...loadedBlockers[index][roomIndex].map((slot) => slot.label), ...teacherBlockers[index].map((slot) => `Instructor: ${slot.label}`), ...requests.flatMap((other, otherIndex) => best[otherIndex] >= 0 && conflict[index][otherIndex] && (best[otherIndex] === roomIndex || sameInstructor(request, other)) ? [`Draft ${other.id}: ${other.title}`] : [])];
          return `${room.name}: overlaps ${blockers.join(", ") || "no supplied classroom meeting the required features"}.`;
        }),
      ];
      if (!rooms.some((room) => eligible(index, room))) reasons.push("No supplied classroom satisfies the requested capacity and required features.");
      unassigned.push({ request, reasons: [...reasons, ...exclusionNotes] });
      return;
    }
    const room = rooms[selectedRoom];
    assignments.push({ request, room: { ...room }, datesChecked: dates(request).size,
      reasons: [
        `${room.name} has ${room.capacity} seats for ${request.enrollment} students.`,
        `No overlap was found on ${dates(request).size} meeting date${dates(request).size === 1 ? "" : "s"} in the loaded schedule and this draft.`,
        ...exclusionNotes,
        ...(hasPreferences(index) ? [preferenceMet(index, room) ? "Matches the recorded room and building preferences." : "Uses an alternative to improve the complete allocation; recorded preferences are unmet."] : []),
        ...(preferences[index].previousRooms.size ? [preferences[index].previousRooms.has(room.id) ? "Retains a room from recorded assignment history or the current assignment." : "Changes room to satisfy the selected allocation policy."] : []),
        ...((policy === "teaching-continuity" || policy === "historical-evidence") && verifiedTeachingRooms[index].size ? [verifiedTeachingRooms[index].has(room.id) ? "Preserves a verified prior room for this instructor teaching the same course (CONFIRMED continuity evidence)." : "Uses another eligible room; the verified teaching-continuity request could not be retained in the selected complete plan."] : []),
        ...(policy === "historical-evidence" && publishedTeachingRooms[index].size ? [publishedTeachingRooms[index].has(room.id) ? "Uses a prior room from a PENDING published schedule for the same instructor and course; this advisory evidence is pending review and is not a stated preference." : "Uses another eligible room after assignment count, confirmed continuity and current preferences; the PENDING published schedule is advisory only."] : []),
        `Allocated using the ${policy} policy with capacity fit as a final tie-breaker.`,
      ],
      alternativeRoomIds: candidates[index].filter((roomIndex) => roomIndex !== selectedRoom && compatible(index, roomIndex, best)).map((roomIndex) => rooms[roomIndex].id),
    });
  });
  assignments.sort((a, b) => compareText(a.request.id, b.request.id));
  unassigned.sort((a, b) => compareText(a.request.id, b.request.id));
  return {
    status: "DRAFT", assignments, unassigned,
    warnings: [
      "Checked against the loaded schedule only; no live availability recheck was performed.",
      "Review room capacities, access rules and approvals before booking. This draft creates no reservations.",
      limitReached ? `Search stopped after ${explored} explored states; the best valid draft is shown and optimality is unproven.` : `The bounded search explored ${explored} states and established the optimum for the supplied constraints and policy.`,
      ...(rooms.some((room) => !room.category) ? ["Some room categories are unknown; confirm teaching eligibility before approving those rooms."] : []),
      ...(requests.some((request) => request.instructorId && !profiles.has(request.instructorId)) ? ["Some instructor IDs have no stored profile; preferences and assignment history may be incomplete."] : []),
      ...history.warnings,
      ...(policy === "teaching-continuity" || policy === "historical-evidence" ? ["Teaching continuity uses confirmed prior teaching of the same course, not first login, age, title or inferred UNC seniority. Missing history is unknown, not proof that an instructor is new.", ...(verifiedTeachingRooms.every((rooms) => !rooms.size) ? ["No verified prior teaching-room evidence matched this request. The teaching-continuity criterion has no effect."] : [])] : []),
      ...(policy === "historical-evidence" ? ["Pending published schedules are advisory only. Planning drafts, rejected records and current or future terms provide no historical room priority or preference debt."] : []),
    ],
    summary: { requested: requests.length, proposed: assignments.length, unassigned: unassigned.length },
    checkedAgainst: "loaded-schedule", requiresLiveRecheck: true, policy, metrics: bestMetrics,
    instructorOutcomes: outcomes(best), search: { explored, limitReached, optimal: !limitReached },
  };
}
