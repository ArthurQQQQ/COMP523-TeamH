import { normalizeHistoryCourseCode } from "./course-history-identity";
import { parseTerm } from "./plan";
import { parseDayPattern, parseTime } from "./scheduling";
import type { AllocationPolicy, SemesterRequest } from "./semester-planner";

const roomRequest = /^(?:please )?(?:find (?:the best|a) (?:classroom|room)|draft a room) for ([A-Z]{2,8}\s*\d{1,4}[A-Z]?)(?: with ([\p{L}\p{M} .’'\-]{2,100}))? in (\d{4}\s*(?:SP|SU|FA|S1|S2)|(?:Spring|Summer(?: I{1,2})?|Fall)\s+\d{4})$/iu;
const meeting = /^(?:it has|enrollment is) (\d{1,5}) students? and meets ([a-z/, ]+) from (\d{1,2}:\d{2}(?:\s*(?:am|pm))?)\s*(?:to|[-–—])\s*(\d{1,2}:\d{2}(?:\s*(?:am|pm))?),? (\d{4}-\d{2}-\d{2}) (?:to|through) (\d{4}-\d{2}-\d{2})$/iu;
const weekdays = /\b(mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?s?\b/giu;
const pending = /^(?:please )?use pending published history$/iu;

export type CourseRoomDraft = { request: SemesterRequest; policy: AllocationPolicy } | { error: string };

/** A single proposed section. Each accepted clause maps to an explicit planner field. */
export function parseCourseRoomDraft(message: string): CourseRoomDraft | null {
  const input = message.normalize("NFKC").trim().replace(/\s+/gu, " ").replace(/[.!?]$/u, "");
  const [course, schedule, ...requirements] = input.split(/(?<=\S)[.!?]\s+(?=[\p{L}])/u);
  const identity = roomRequest.exec(course);
  if (!identity || !schedule) return null;
  const datesAndTime = meeting.exec(schedule);
  if (!datesAndTime) return null;

  const [, courseLabel, instructorName, termLabel] = identity;
  const [, enrollment, dayText, startTime, endTime, startDate, endDate] = datesAndTime;
  const courseCode = normalizeHistoryCourseCode(courseLabel);
  const term = parseTerm(termLabel);
  if (!courseCode || !term) return null;

  let preferredBuilding: string | undefined;
  let requiredFeatures: string[] | undefined;
  let usePendingHistory = false;
  for (const clause of requirements) {
    const preference = /^prefer ([\p{L}\p{N}\p{M} &’'\-]{2,80})$/iu.exec(clause);
    const features = /^it needs? (?:an? )?([\p{L}\p{N}\p{M}, +\-]{2,100})$/iu.exec(clause);
    if (preference && !preferredBuilding) preferredBuilding = preference[1];
    else if (features && !requiredFeatures) requiredFeatures = features[1].split(/,\s*|\s+and\s+/iu).filter(Boolean);
    else if (pending.test(clause) && !usePendingHistory) usePendingHistory = true;
    else return null;
  }

  try {
    const days = parseDayPattern(dayText.replace(/\band\b/giu, " ").replaceAll("/", " ").replace(weekdays, "$1"));
    const startMinute = parseTime(startTime);
    const endMinute = parseTime(endTime);
    if (/[ap]m$/iu.test(startTime) !== /[ap]m$/iu.test(endTime)) return { error: "Use AM or PM for both class times, or use 24-hour times for both." };
    if (!startDate.startsWith(term.slice(0, 4)) || !endDate.startsWith(term.slice(0, 4))) return { error: "Use class dates in the same calendar year as the requested academic term." };
    if (usePendingHistory && !instructorName) return { error: "Include the instructor’s full name to use pending published history for this class." };
    return {
      request: {
        id: `assistant-draft:${term}:${courseCode}`, title: courseCode, courseCode, term,
        instructorName, enrollment: Number(enrollment), days, startMinute, endMinute, startDate, endDate,
        preferredBuilding, requiredFeatures,
      },
      policy: usePendingHistory ? "historical-evidence" : instructorName ? "teaching-continuity" : "balanced",
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Enter weekdays and start and end times for the class." };
  }
}
