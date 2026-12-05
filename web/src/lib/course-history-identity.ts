/** Shared, literal course identity rules for historical evidence and assignment facts. */
export function normalizeHistoryCourseCode(value: string | null | undefined): string | null {
  const compact = (value ?? "").normalize("NFKC").replace(/\s+/gu, "").toUpperCase();
  const match = /^([A-Z]{2,8})(\d{1,4}[A-Z]?)$/u.exec(compact);
  return match ? `${match[1]} ${match[2]}` : null;
}

export function normalizeHistoryTopic(value: string | null | undefined): string {
  return (value ?? "").normalize("NFKC").trim().replace(/^special\s+topics\s*:\s*/iu, "")
    .replace(/\s+/gu, " ").toLocaleLowerCase("en-US");
}

export function isHistorySpecialCourse(value: string): boolean {
  return /^COMP (?:79|89|590|790)H?$/u.test(normalizeHistoryCourseCode(value) ?? "");
}

export interface HistoryFactIdentityInput {
  term: string;
  classNumber?: string | null;
  courseCode?: string | null;
  courseTopic?: string | null;
  identityKey?: string | null;
  courseLabel?: string | null;
}

/** Class Numbers identify one term's section; explicit different topics outrank generic labels. */
export function historyFactIdentity(entry: HistoryFactIdentityInput): string {
  const classNumber = entry.classNumber?.trim();
  if (classNumber && /^\d{1,12}$/u.test(classNumber)) return JSON.stringify([entry.term, "class", classNumber]);
  const code = normalizeHistoryCourseCode(entry.courseCode);
  const topic = normalizeHistoryTopic(entry.courseTopic);
  const explicitTopic = Boolean(topic && topic !== "special topics" && normalizeHistoryCourseCode(topic) !== code);
  if (code && (explicitTopic || !isHistorySpecialCourse(code))) {
    return JSON.stringify([entry.term, "course", code, explicitTopic ? topic : ""]);
  }
  const identityKey = entry.identityKey?.normalize("NFKC").trim();
  if (identityKey) return JSON.stringify([entry.term, "key", identityKey, topic]);
  return JSON.stringify([entry.term, "label", normalizeHistoryTopic(entry.courseLabel), topic]);
}
