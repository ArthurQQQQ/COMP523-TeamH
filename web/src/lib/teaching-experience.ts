import { historyFactIdentity, normalizeHistoryCourseCode, normalizeHistoryTopic } from "./course-history-identity";

export interface TeachingExperienceProfile {
  id: string;
  uncStartDate: Date | string | null;
  affiliationSource?: string | null;
  affiliationConfirmedAt?: Date | string | null;
  affiliationConfirmedBy?: string | null;
}

export interface TeachingExperienceHistory {
  id: string;
  instructorId: string;
  term: string;
  classNumber?: string | null;
  courseCode?: string | null;
  courseTopic?: string | null;
  identityKey?: string | null;
  roomId: string;
  recordedAt: Date | string;
  verified: boolean;
  evidenceSource?: string | null;
  verifiedBy?: string | null;
  verifiedAt?: Date | string | null;
}

export interface TeachingExperienceTarget {
  term: string;
  courseCode: string;
  courseTopic?: string | null;
  isSpecialTopic?: boolean;
}

export interface TeachingExperience {
  affiliation: { status: "recorded" | "unknown"; startedOn?: string; source?: string };
  courseExperience: {
    status: "returning" | "no_verified_history" | "unknown";
    priorTerms: string[];
    priorRoomIds: string[];
    evidenceCount: number;
    notes: string[];
  };
  method: "verified_prior_course_history";
  asOf: string;
  notes: string[];
}

const nonempty = (value: string | null | undefined) => Boolean(value?.trim());
const normalizeTopic = normalizeHistoryTopic;
const normalizeCode = normalizeHistoryCourseCode;
function termOrder(value: string): number | null {
  const match = /^(\d{4})(SP|SU|FA)$/u.exec(value);
  return match ? Number(match[1]) * 3 + ["SP", "SU", "FA"].indexOf(match[2]) : null;
}
function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}
function timestamp(value: Date | string | null | undefined): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value !== "string" || !validDate(value.slice(0, 10))) return null;
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2}))?$/u.test(value)) return null;
  const time = Date.parse(value.length === 10 ? `${value}T00:00:00.000Z` : value);
  return Number.isFinite(time) ? time : null;
}
const newYorkDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
function recordedByDate(value: Date | string | null | undefined, asOfDateISO: string): boolean {
  const time = timestamp(value);
  if (time === null) return false;
  // Date-only historical values already name a calendar day. Actual timestamps
  // use the workspace's New York day, including the correct DST offset.
  const day = typeof value === "string" && value.length === 10 ? value : newYorkDay.format(new Date(time));
  return day <= asOfDateISO;
}

/**
 * Describes recorded evidence, not employee seniority or a right to a particular room.
 * Class Numbers identify a section within a term; they never establish course identity across terms.
 */
export function deriveTeachingExperience(
  profile: TeachingExperienceProfile,
  history: readonly TeachingExperienceHistory[],
  target: TeachingExperienceTarget,
  asOfDateISO: string,
): TeachingExperience {
  if (!validDate(asOfDateISO)) throw new RangeError("Teaching experience requires a valid as-of date in YYYY-MM-DD format.");
  const result: TeachingExperience = {
    affiliation: { status: "unknown" },
    courseExperience: { status: "no_verified_history", priorTerms: [], priorRoomIds: [], evidenceCount: 0, notes: [] },
    method: "verified_prior_course_history", asOf: asOfDateISO,
    notes: ["App sign-in dates are not evidence of when an instructor joined UNC. No seniority priority is inferred."],
  };

  const started = timestamp(profile.uncStartDate);
  // UNC start is a SQL DATE, so its UTC-midnight representation must retain its
  // literal calendar date rather than shifting to the preceding New York day.
  const startedOn = started === null ? null : new Date(started).toISOString().slice(0, 10);
  if (startedOn !== null && startedOn <= asOfDateISO && recordedByDate(profile.affiliationConfirmedAt, asOfDateISO) && nonempty(profile.affiliationSource) && nonempty(profile.affiliationConfirmedBy)) {
    result.affiliation = { status: "recorded", startedOn, source: profile.affiliationSource!.trim() };
  } else result.notes.push("UNC start date is unknown or lacks a confirmed source as of this date.");

  const courseCode = normalizeCode(target.courseCode);
  const targetOrder = termOrder(target.term);
  const topic = normalizeTopic(target.courseTopic);
  if (!courseCode || targetOrder === null || (target.isSpecialTopic && !topic)) {
    result.courseExperience.status = "unknown";
    result.courseExperience.notes.push("Confirm the target term and course code; special-topic courses also require an exact topic.");
    return result;
  }

  let uncertain = 0;
  const groups = new Map<string, TeachingExperienceHistory[]>();
  for (const fact of history) {
    if (fact.instructorId !== profile.id) continue;
    const order = termOrder(fact.term);
    if (order !== null && order >= targetOrder) continue;
    const recordedCode = normalizeCode(fact.courseCode);
    if (order === null) { if (!recordedCode || recordedCode === courseCode) uncertain += 1; continue; }
    const classNumber = fact.classNumber?.trim();
    const hasClassNumber = Boolean(classNumber && /^\d{1,10}$/u.test(classNumber));
    if (!hasClassNumber && !recordedCode) { uncertain += 1; continue; }
    const key = historyFactIdentity(fact);
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }

  const selected: TeachingExperienceHistory[] = [];
  for (const group of groups.values()) {
    if (!group.some((fact) => !normalizeCode(fact.courseCode) || normalizeCode(fact.courseCode) === courseCode)) continue;
    // A correction with an unreadable timestamp cannot safely be ordered against an older fact.
    if (group.some((fact) => timestamp(fact.recordedAt) === null)) { uncertain += 1; continue; }
    const eligible = group.filter((fact) => recordedByDate(fact.recordedAt, asOfDateISO));
    if (!eligible.length) continue;
    const latestTime = Math.max(...eligible.map((fact) => timestamp(fact.recordedAt)!));
    const latest = eligible.filter((fact) => timestamp(fact.recordedAt) === latestTime);
    const latestCodes = latest.map((fact) => normalizeCode(fact.courseCode));
    // Select a corrected section before matching its course; an old identity must not survive a newer correction.
    if (!latestCodes.some((code) => !code || code === courseCode)) continue;
    if (latestCodes.some((code) => code !== courseCode)) { uncertain += 1; continue; }
    if (target.isSpecialTopic) {
      const latestTopics = latest.map((fact) => normalizeTopic(fact.courseTopic));
      if (!latestTopics.some((value) => !value || value === topic)) continue;
      if (latestTopics.some((value) => value !== topic)) { uncertain += 1; continue; }
    }
    const verified = latest.every((fact) => {
      return fact.verified && nonempty(fact.evidenceSource) && nonempty(fact.verifiedBy) && recordedByDate(fact.verifiedAt, asOfDateISO) && nonempty(fact.roomId);
    });
    const rooms = new Set(latest.map((fact) => fact.roomId));
    if (!verified || rooms.size !== 1) { uncertain += 1; continue; }
    // Identical tied rows describe one fact. Conflicting tied rooms describe no verified preference.
    selected.push([...latest].sort((a, b) => a.id.localeCompare(b.id))[0]);
  }

  result.courseExperience.evidenceCount = selected.length;
  result.courseExperience.priorTerms = [...new Set(selected.map((fact) => fact.term))].sort((a, b) => termOrder(b)! - termOrder(a)!);
  result.courseExperience.priorRoomIds = [...new Set(selected.map((fact) => fact.roomId))].sort();
  result.courseExperience.status = selected.length ? "returning" : uncertain ? "unknown" : "no_verified_history";
  if (selected.length) result.courseExperience.notes.push("Only verified records from earlier terms with the same course code and, when required, exact topic are counted. Past rooms are evidence, not stated preferences.");
  else result.courseExperience.notes.push("No verified prior teaching record does not prove that this instructor is new to the course.");
  if (uncertain) result.courseExperience.notes.push(`${uncertain} incomplete, unconfirmed or ambiguous historical fact groups were excluded.`);
  return result;
}

