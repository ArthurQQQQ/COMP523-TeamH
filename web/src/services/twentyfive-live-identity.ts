import type { ImportedMeeting } from "@/integrations/twentyfive-live/map";

export interface ImportedSectionIdentity {
  term: string;
  classNumber: string | null;
  code: string;
  section: string;
  externalId: string;
}

export function sectionIdentities(meeting: ImportedMeeting): ImportedSectionIdentity[] {
  const sections = [
    { classNumber: meeting.classNumber, code: meeting.code, section: meeting.section },
    ...meeting.combinedSections,
  ];
  return sections.map((section) => ({
    ...section,
    term: meeting.term,
    externalId: section.classNumber
      ? `class:${meeting.term}:${section.classNumber}`
      : `course:${meeting.term}:${section.code}:${section.section}`,
  }));
}

export const reservationIdentity = (term: string, externalId: string) => `reservation:${term}:${externalId}`;

interface Pattern {
  roomId: string | null;
  days: string[];
  startMinute: number;
  endMinute: number;
  startDate: Date;
  endDate: Date;
}

export interface IncomingPattern extends Pattern {
  externalId: string;
  aliasMeetingId?: string | null;
}

export interface StoredPattern extends Pattern {
  id: string;
  externalId: string | null;
}

function samePattern(a: Pattern, b: Pattern): boolean {
  return a.roomId === b.roomId && [...a.days].sort().join() === [...b.days].sort().join() &&
    a.startMinute === b.startMinute && a.endMinute === b.endMinute &&
    a.startDate.getTime() === b.startDate.getTime() && a.endDate.getTime() === b.endDate.getTime();
}

/**
 * Retain a meeting ID across source ID changes. Multiple changed weekly patterns need an explicit
 * source identity, since matching them by a guessed room or start time can overwrite the wrong one.
 */
export function reconcileMeetingIdentities(incoming: IncomingPattern[], stored: StoredPattern[]): Map<string, string> {
  const matches = new Map<string, string>();
  const used = new Set<string>();
  if (new Set(incoming.map((item) => item.externalId)).size !== incoming.length) {
    throw new Error("The 25Live import contains duplicate meeting identifiers.");
  }
  for (let index = 0; index < incoming.length; index++) {
    if (incoming.slice(index + 1).some((item) => samePattern(incoming[index], item))) {
      throw new Error("Several source identifiers describe the same course meeting pattern. Review the source mappings.");
    }
  }
  for (const item of incoming) {
    const candidates = stored.filter((old) => old.externalId === item.externalId || old.id === item.aliasMeetingId);
    if (candidates.length > 1 || (candidates[0] && used.has(candidates[0].id))) {
      throw new Error("Several source patterns identify the same stored meeting. Review the source mappings.");
    }
    if (candidates[0]) {
      matches.set(item.externalId, candidates[0].id);
      used.add(candidates[0].id);
    }
  }
  for (const item of incoming.filter((entry) => !matches.has(entry.externalId))) {
    const candidates = stored.filter((old) => !used.has(old.id) && samePattern(item, old));
    if (candidates.length > 1) throw new Error("Several stored meetings match the imported pattern. Review the source mappings.");
    if (candidates[0]) {
      matches.set(item.externalId, candidates[0].id);
      used.add(candidates[0].id);
    }
  }
  const remainingIncoming = incoming.filter((item) => !matches.has(item.externalId));
  const remainingStored = stored.filter((item) => !used.has(item.id));
  if (remainingIncoming.length === 1 && remainingStored.length === 1) {
    matches.set(remainingIncoming[0].externalId, remainingStored[0].id);
  } else if (remainingIncoming.length && remainingStored.length) {
    throw new Error("More than one weekly pattern changed for this course. Review the source mappings before importing.");
  }
  return matches;
}
