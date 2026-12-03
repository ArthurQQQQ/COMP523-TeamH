import { z } from "zod";
import type { OpenRouterTool } from "@/integrations/openrouter";
import { normalizeHistoricalInstructorName, type HistoricalEvidenceRecord, type HistoricalEvidenceResult } from "@/lib/historical-evidence";
import { isHistorySpecialCourse, normalizeHistoryCourseCode, normalizeHistoryTopic } from "@/lib/course-history-identity";

const term = z.string().regex(/^\d{4}(SP|SU|FA)$/u);
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});
export const HistoricalSearchArguments = z.object({ query: z.string().trim().min(1).max(200), beforeTerm: term.nullable() }).strict();
export const HistoricalPreviewArguments = z.object({
  recordId: z.string().trim().min(1).max(160), targetTerm: term,
  courseCode: z.string().trim().min(1).max(40).nullable(), enrollment: z.number().int().positive().safe(),
  days: z.array(z.enum(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"])).min(1).max(7).refine((days) => new Set(days).size === days.length),
  startMinute: z.number().int().min(0).max(1439), endMinute: z.number().int().min(1).max(1440),
  startDate: calendarDate, endDate: calendarDate, usePendingHistory: z.boolean(),
}).strict().refine((input) => input.startMinute < input.endMinute && input.startDate <= input.endDate);

export const HISTORICAL_AGENT_TOOLS: OpenRouterTool[] = [
  { type: "function", function: { name: "search_teaching_evidence", description: "Search published historical course schedules and planning drafts by course, topic or instructor. These source records may be Pending review, Confirmed or Rejected. Keep the status and source with every factual claim. With no cutoff, send the JSON value null for beforeTerm, never the strings None or null. A cutoff is a complete academic term such as 2027SP. This is distinct from verified lookup_teaching_history.", strict: true, parameters: { type: "object", properties: { query: { type: "string", minLength: 1, maxLength: 200 }, beforeTerm: { type: ["string", "null"], pattern: "^[0-9]{4}(SP|SU|FA)$", description: "Use JSON null (without quotes) when no cutoff is requested. Otherwise use YYYYSP, YYYYSU or YYYYFA, for example 2027SP. Never send None, undefined, the string null or a bare year." } }, required: ["query", "beforeTerm"], additionalProperties: false } } },
  { type: "function", function: { name: "preview_historical_course", description: "Preview one source record discovered by search_teaching_evidence in THIS request, using a future target schedule supplied by the user. Ask for missing target term, enrollment, days, times, start/end dates. Never copy these values or Class Number from historical source data. courseCode:null is allowed only for an unambiguous code; choose an explicit alias for a combined listing. usePendingHistory must be false unless the user explicitly opts into pending published history. Read-only; planning drafts and Rejected sources cannot be previewed.", strict: true, parameters: { type: "object", properties: {
    recordId: { type: "string", minLength: 1, maxLength: 160 }, targetTerm: { type: "string", pattern: "^[0-9]{4}(SP|SU|FA)$" }, courseCode: { type: ["string", "null"], minLength: 1, maxLength: 40 },
    enrollment: { type: "integer", minimum: 1 }, days: { type: "array", minItems: 1, maxItems: 7, uniqueItems: true, items: { type: "string", enum: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] } },
    startMinute: { type: "integer", minimum: 0, maximum: 1439 }, endMinute: { type: "integer", minimum: 1, maximum: 1440 }, startDate: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" }, endDate: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" }, usePendingHistory: { type: "boolean" },
  }, required: ["recordId", "targetTerm", "courseCode", "enrollment", "days", "startMinute", "endMinute", "startDate", "endDate", "usePendingHistory"], additionalProperties: false } } },
];

const bounded = (value: string, maximum: number) => value.length > maximum ? `${value.slice(0, maximum - 1)}…` : value;
export function compactHistoricalEvidence(result: HistoricalEvidenceResult): Record<string, unknown> {
  const records = result.records.slice(0, 12).map((row) => ({ id: bounded(row.id, 160), term: row.term, section: bounded(row.section, 16), courseCode: row.courseCode === null ? null : bounded(row.courseCode, 40), courseAliases: row.courseAliases.slice(0, 8).map((code) => bounded(code, 40)), title: bounded(row.title, 100), instructorName: row.instructorName === null ? null : bounded(row.instructorName, 100), roomName: row.roomName === null ? null : bounded(row.roomName, 60), evidenceKind: row.evidenceKind, reviewStatus: row.reviewStatus, sourceName: bounded(row.sourceName, 100), sourceUrl: bounded(row.sourceUrl, 300), sourceRow: row.sourceRow }));
  const summary = { total: result.total, matchedTotal: result.matchedTotal, counts: result.counts, offset: result.offset, limit: result.limit, hasMore: result.hasMore, records, recordsOmitted: result.records.length - records.length, note: bounded(result.note, 300) };
  // Bound escaped source strings as well as their character counts.
  while (new TextEncoder().encode(JSON.stringify(summary)).length > 20_000 && records.length) { records.pop(); summary.recordsOmitted++; }
  return summary;
}

export function historicalEvidenceExplanation(result: HistoricalEvidenceResult, language: "en" | "zh" = "en"): string {
  const t = (en: string, zh: string) => language === "zh" ? zh : en;
  const sentences = [t(`Found ${result.matchedTotal} historical source records; showing ${result.records.length} of ${result.total} stored records.`, `查到 ${result.matchedTotal} 条历史来源记录，显示 ${result.records.length} 条；资料库共 ${result.total} 条。`)];
  for (const row of result.records.slice(0, 5)) {
    const status = row.reviewStatus === "PENDING" ? t("Pending review", "待审核（Pending review）") : row.reviewStatus === "CONFIRMED" ? t("Confirmed", "已确认") : t("Rejected", "已拒绝");
    const kind = row.evidenceKind === "historical_planning_draft" ? t("historical planning draft", "历史排课草案") : t("published course schedule", "已发布课程表");
    sentences.push(`${row.term} ${bounded(row.courseCode ?? row.courseAliases.join(" / "), 80)} · ${bounded(row.title, 120)} · ${bounded(row.instructorName ?? t("Instructor unrecorded", "教师未登记"), 100)} · ${bounded(row.roomName ?? row.roomRaw ?? t("Room unrecorded", "房间未登记"), 80)}. ${status}; ${kind}. ${t("Source", "来源")}: ${bounded(row.sourceName, 160)} (${row.sourceUrl}), ${t("row", "行")} ${row.sourceRow}.`);
  }
  sentences.push(t("Pending published history is advisory only and requires explicit opt-in for a room preview. Historical rooms do not establish preferences, employment seniority or present availability. Planning drafts and Rejected sources receive no room priority.", "待审核的已发布历史资料仅供参考，分房预览使用它需要明确同意。历史房间不能证明教师偏好、任职资历或当前空闲；排课草案和已拒绝来源没有分房优先权。"));
  return sentences.join("\n\n");
}


type HistoricalTarget = z.infer<typeof HistoricalPreviewArguments>;
type Supplied<T> = T | null | undefined;
const unique = <T,>(values: T[]): Supplied<T> => values.length ? new Set(values).size === 1 ? values[0] : null : undefined;
function latest<T>(turns: string[], parse: (turn: string) => Supplied<T>): Supplied<T> {
  for (const turn of [...turns].reverse()) { const value = parse(turn.normalize("NFKC")); if (value !== undefined) return value; }
  return undefined;
}
const alternative = /\bor\b|\beither\b|或者|还是|或是/iu;
function suppliedTerm(turn: string): Supplied<string> {
  const labelled = [...turn.matchAll(/(?:targetTerm|target\s+term|目标学期)[\s"':=：]*(\d{4}(?:SP|SU|FA))/giu)].map((match) => match[1].toUpperCase());
  if (labelled.length) return unique(labelled);
  const terms = [...turn.matchAll(/\b(\d{4}(?:SP|SU|FA))\b/giu)].map((match) => match[1].toUpperCase());
  for (const match of turn.matchAll(/(\d{4})(?:\s*年)?\s*(spring|summer|fall|autumn|春季?|夏季?|秋季?)|(spring|summer|fall|autumn)\s+(\d{4})/giu)) {
    const season = (match[2] ?? match[3]).toLowerCase();
    terms.push(`${match[1] ?? match[4]}${/^(?:spring|春)/u.test(season) ? "SP" : /^(?:summer|夏)/u.test(season) ? "SU" : "FA"}`);
  }
  return terms.length ? unique(terms) : /target\s+term|目标学期/iu.test(turn) ? null : undefined;
}
function suppliedEnrollment(turn: string): Supplied<number> {
  const values = [...turn.matchAll(/\b(\d+)\s*(?:students?\b|people\b|人|名(?:学生)?)/giu)].map((match) => Number(match[1]));
  for (const match of turn.matchAll(/(?:enrollment|人数|学生数)[\s"':=：]*(\d+)(?!\d)/giu)) values.push(Number(match[1]));
  if (values.length && /(?:\bnot\b|不要|不是|别用)\s*\d+\s*(?:students?|people|人|名)/iu.test(turn)) return null;
  return values.length ? unique(values) : /\benrollment\b|\bstudents?\b|人数|学生数/iu.test(turn) ? null : undefined;
}
function suppliedDays(turn: string): Supplied<string> {
  const values = new Set<string>();
  const names = { MON: /\bmon(?:day)?s?\b/giu, TUE: /\btue(?:sday)?s?\b/giu, WED: /\bwed(?:nesday)?s?\b/giu, THU: /\bthu(?:rsday)?s?\b/giu, FRI: /\bfri(?:day)?s?\b/giu, SAT: /\bsat(?:urday)?s?\b/giu, SUN: /\bsun(?:day)?s?\b/giu };
  for (const [day, pattern] of Object.entries(names)) if ([...turn.matchAll(pattern)].length) values.add(day);
  const compact: Record<string, string[]> = { MW: ["MON", "WED"], MWF: ["MON", "WED", "FRI"], TR: ["TUE", "THU"], TTH: ["TUE", "THU"] };
  for (const match of turn.matchAll(/\b(MWF|MW|TR|TTH)\b/giu)) for (const day of compact[match[1].toUpperCase()]) values.add(day);
  const chinese: Record<string, string> = { 一: "MON", 二: "TUE", 三: "WED", 四: "THU", 五: "FRI", 六: "SAT", 日: "SUN", 天: "SUN" };
  for (const match of turn.matchAll(/(?:周|星期|礼拜)[一二三四五六日天](?:\s*[、/和及与,，]\s*(?:(?:周|星期|礼拜))?[一二三四五六日天])*/gu)) {
    for (const day of match[0].replace(/周|星期|礼拜/gu, "").match(/[一二三四五六日天]/gu) ?? []) values.add(chinese[day]);
  }
  if (!values.size) return /\b(?:meeting\s+)?days\b|上课星期|每周|星期|礼拜/iu.test(turn) ? null : undefined;
  if (alternative.test(turn) || /(?:\bnot\b|except|exclude|rather\s+than|instead\s+of|不要|不用|不含|除了).{0,16}(?:mon|tue|wed|thu|fri|sat|sun|MWF|MW|TR|周|星期)/iu.test(turn)) return null;
  if (/(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|(?:周|星期)[一二三四五六日天])\s*(?:through|until|to|至|到)/iu.test(turn)) return null;
  return [...values].sort().join("|");
}
function suppliedTimes(turn: string): Supplied<string> {
  const explicitStart = [...turn.matchAll(/startMinute[\s"':=：]*(\d+)/giu)].map((match) => Number(match[1]));
  const explicitEnd = [...turn.matchAll(/endMinute[\s"':=：]*(\d+)/giu)].map((match) => Number(match[1]));
  if (explicitStart.length || explicitEnd.length) return explicitStart.length === 1 && explicitEnd.length === 1 ? `${explicitStart[0]}|${explicitEnd[0]}` : null;
  const matches = [...turn.matchAll(/(?:(上午|下午|晚上|早上|中午)\s*)?(\d{1,2}):([0-5]\d)\s*(am|pm|a\.m\.|p\.m\.)?/giu)];
  if (!matches.length) return /\btimes?\b|startMinute|endMinute|起止时间|上课时间|开始时间|结束时间/iu.test(turn) ? null : undefined;
  if (matches.length !== 2 || alternative.test(turn)) return null;
  const meridiems = matches.map((match) => match[1] || match[4] || "");
  if (Boolean(meridiems[0]) !== Boolean(meridiems[1])) return null;
  const values = matches.map((match) => {
    let hour = Number(match[2]); const marker = (match[1] ?? match[4] ?? "").toLowerCase();
    if (marker) { if (hour < 1 || hour > 12) return null; hour %= 12; if (/pm|p\.m\.|下午|晚上|中午/u.test(marker)) hour += 12; }
    else if (hour > 23) return null;
    return hour * 60 + Number(match[3]);
  });
  if (values.some((value) => value === null)) return null;
  const between = turn.slice((matches[0].index ?? 0) + matches[0][0].length, matches[1].index);
  if (!/[-–—]|\bto\b|\buntil\b|至|到/iu.test(between) && !/(?:start|开始|起始).{0,15}\d{1,2}:.*(?:end|结束|截止).{0,15}\d{1,2}:/iu.test(turn)) return null;
  return values.join("|");
}
function suppliedDates(turn: string): Supplied<string> {
  const starts = [...turn.matchAll(/(?:startDate|start\s+date|开始日期|起始日期)[\s"':=：]*(\d{4}-\d{2}-\d{2})/giu)].map((match) => match[1]);
  const ends = [...turn.matchAll(/(?:endDate|end\s+date|结束日期|截止日期)[\s"':=：]*(\d{4}-\d{2}-\d{2})/giu)].map((match) => match[1]);
  if (starts.length || ends.length) return starts.length === 1 && ends.length === 1 ? `${starts[0]}|${ends[0]}` : null;
  const matches = [...turn.matchAll(/\b\d{4}-\d{2}-\d{2}\b/gu)];
  if (!matches.length) return /\bdates?\b|日期/iu.test(turn) ? null : undefined;
  if (alternative.test(turn)) return null;
  if (matches.length === 1) return /\bon\s+\d{4}-\d{2}-\d{2}|single[-\s]day|one[-\s]day|仅(?:在)?\s*\d{4}-\d{2}-\d{2}|单日|当天/iu.test(turn) ? `${matches[0][0]}|${matches[0][0]}` : null;
  if (matches.length !== 2) return null;
  const between = turn.slice((matches[0].index ?? 0) + matches[0][0].length, matches[1].index);
  return /[-–—]|\bto\b|\buntil\b|\bthrough\b|至|到/iu.test(between) ? `${matches[0][0]}|${matches[1][0]}` : null;
}

/** Each exact field comes from the latest user turn that supplies or corrects it. Ambiguity asks for a full schedule. */
export function historicalTargetIsGrounded(target: HistoricalTarget, userContext: string | string[]): boolean {
  const turns = Array.isArray(userContext) ? userContext : [userContext];
  return latest(turns, suppliedTerm) === target.targetTerm && latest(turns, suppliedEnrollment) === target.enrollment &&
    latest(turns, suppliedDays) === [...target.days].sort().join("|") && latest(turns, suppliedTimes) === `${target.startMinute}|${target.endMinute}` &&
    latest(turns, suppliedDates) === `${target.startDate}|${target.endDate}`;
}

export function hasPendingHistoryConsent(userTurns: string[]): boolean {
  for (const turn of [...userTurns].reverse()) {
    const clauses = turn.normalize("NFKC").match(/[^.!?。！？;；\n]+[.!?。！？;；]?/gu) ?? [];
    for (const clause of clauses.reverse()) {
      if (/\b(?:verified|confirmed)\s+only\b|\bonly\s+(?:use\s+)?(?:verified|confirmed)\b|只(?:使用|采用|用)?已(?:核实|确认)|仅(?:使用|采用|用)?已(?:核实|确认)/iu.test(clause)) return false;
      if (!/(?:pending|unreviewed).{0,35}(?:history|evidence|rooms?)|待审核.{0,16}(?:历史|资料|证据|房间)/iu.test(clause)) continue;
      if (/[?？]|\b(?:can|could|may|should|would|whether)\b|是否|要不要|能不能|能否|吗|\bif\b|\bunless\b|如果|除非/iu.test(clause)) return false;
      if (/(?:do\s+not|don't|\bnot\b|without|exclude|avoid|never|\bno\b|stop|remove|disable|decline|cancel).{0,35}(?:pending|unreviewed)|(?:不|别|拒绝|取消|停止).{0,16}待审核/iu.test(clause)) return false;
      return /(?:^|[,，])\s*(?:(?:yes|actually)[,，]?\s*)?(?:please\s+)?(?:use|include|allow|enable|opt\s*in\s*(?:to)?|i\s+(?:approve|consent\s+to|opt\s*in\s*(?:to)?)).{0,45}(?:pending|unreviewed)|(?:^|[,，])\s*(?:请|可以|同意|允许|是的[,，]?\s*)?(?:使用|采用|参考|纳入|启用|同意使用|允许使用).{0,16}待审核/iu.test(clause);
    }
  }
  return false;
}

export interface HistoricalSourceScope { records: HistoricalEvidenceRecord[]; exposedIds: string[]; complete: boolean }
function recordCodes(record: HistoricalEvidenceRecord): string[] {
  return [...new Set([record.courseCode, ...record.courseAliases].flatMap((value) => { const code = normalizeHistoryCourseCode(value); return code ? [code] : []; }))];
}
const normalizeSection = (section: string) => /^\d+$/u.test(section.trim()) ? String(Number(section)) : section.normalize("NFKC").trim().toUpperCase();
const wordTokens = (value: string) => new Set(value.normalize("NFKC").toLocaleLowerCase("en-US").match(/[\p{L}\p{N}]+/gu) ?? []);
function userCodes(turn: string, departments: Set<string>): Supplied<string[]> {
  const codes = [...turn.matchAll(/\b([A-Z]{2,8})\s*(\d{1,4}[A-Z]?)(?:\s*\/\s*(\d{1,4}[A-Z]?))?/giu)].flatMap((match) => departments.has(match[1].toUpperCase()) ? [normalizeHistoryCourseCode(`${match[1]} ${match[2]}`)!, ...(match[3] ? [normalizeHistoryCourseCode(`${match[1]} ${match[3]}`)!] : [])] : []);
  return codes.length ? [...new Set(codes)] : undefined;
}

/** Equivalent fixed-course observations may differ by term/title formatting; teachers, special topics and sections never merge. */
export function historicalSourceIsGrounded(target: HistoricalTarget, scope: HistoricalSourceScope, userTurns: string[]): boolean {
  const records = scope.records.filter((record) => record.evidenceKind === "published_course_schedule" && record.reviewStatus !== "REJECTED");
  const selected = records.find((record) => record.id === target.recordId);
  if (!selected || !scope.exposedIds.includes(selected.id)) return false;
  const selectedCodes = recordCodes(selected);
  const code = normalizeHistoryCourseCode(target.courseCode) ?? (selectedCodes.length === 1 ? selectedCodes[0] : null);
  if (!code || !selectedCodes.includes(code)) return false;
  const parseId = (turn: string): Supplied<string> => {
    if (!/(?:select|choose|use|preview)\s+(?:the\s+)?(?:historical\s+)?(?:source|record)|选择.{0,8}(?:来源|记录)|recordId\s*["':=：]/iu.test(turn)) return undefined;
    const ids = records.filter((record) => turn.includes(record.id)).map((record) => record.id);
    if (!ids.length) return undefined;
    if (/[?？]|\b(?:not|don't|do\s+not)\b|不要|不选|别选/iu.test(turn)) return null;
    return unique(ids);
  };
  let selectionIndex = -1;
  for (let index = userTurns.length - 1; index >= 0; index--) if (parseId(userTurns[index]) !== undefined) { selectionIndex = index; break; }
  const identityTurns = selectionIndex < 0 ? userTurns : userTurns.slice(selectionIndex);
  const explicitId = latest(identityTurns, parseId);
  if (explicitId === null) return false;
  const departments = new Set(records.flatMap(recordCodes).map((value) => value.split(" ")[0]));
  const codes = latest(identityTurns, (turn) => userCodes(turn, departments));
  if ((!codes && explicitId === undefined) || (codes && (codes.length !== 1 || codes[0] !== code))) return false;
  if (selectedCodes.length > 1 && (!codes || codes.length !== 1 || codes[0] !== code)) return false;
  let candidates = records.filter((record) => recordCodes(record).includes(code));
  const instructorNames = latest(identityTurns, (turn) => {
    const tokens = wordTokens(turn);
    const names = [...new Set(records.flatMap((record) => record.instructorName ? [normalizeHistoricalInstructorName(record.instructorName)] : []))].filter((name) => [...wordTokens(name)].every((token) => tokens.has(token)));
    return names.length ? names : /(?:instructor|teacher|教师|老师|教授)\s*[:：=]/iu.test(turn) ? null : undefined;
  });
  if (instructorNames === null) return false;
  if (instructorNames) candidates = candidates.filter((record) => record.instructorName && instructorNames.includes(normalizeHistoricalInstructorName(record.instructorName)));
  const topicNames = latest(identityTurns, (turn) => {
    const normalized = normalizeHistoryTopic(turn);
    const topics = [...new Set(records.filter((record) => recordCodes(record).some(isHistorySpecialCourse)).map((record) => normalizeHistoryTopic(record.title)))].filter((topic) => topic && normalized.includes(topic));
    return topics.length ? topics : /\btopic\s*[:=]|主题\s*[:：]/iu.test(turn) ? null : undefined;
  });
  if (topicNames === null) return false;
  if (topicNames && isHistorySpecialCourse(code)) candidates = candidates.filter((record) => topicNames.includes(normalizeHistoryTopic(record.title)));
  const section = latest(identityTurns, (turn) => {
    const matches = [...turn.matchAll(/(?:\bsection|\bsec\.?|班级|班号)[\s"':=：]*(\d{1,3}|[A-Z]\d{1,3})\b|\b[A-Z]{2,8}\s*\d{1,4}[A-Z]?[.]([0-9]{1,3})\b/giu)].map((match) => normalizeSection(match[1] ?? match[2]));
    return unique(matches);
  });
  if (section === null) return false;
  if (section !== undefined) candidates = candidates.filter((record) => normalizeSection(record.section) === section);
  if (!candidates.some((record) => record.id === selected.id)) return false;
  if (explicitId !== undefined) return explicitId === selected.id;
  if (!scope.complete) return false;
  const identity = (record: HistoricalEvidenceRecord) => JSON.stringify([code, isHistorySpecialCourse(code) ? normalizeHistoryTopic(record.title) : "", record.instructorName ? normalizeHistoricalInstructorName(record.instructorName) : null, normalizeSection(record.section)]);
  return new Set(candidates.map(identity)).size === 1;
}

export function historicalSourceChoices(scope: HistoricalSourceScope): { label: string; value: string }[] {
  return scope.records.filter((record) => scope.exposedIds.includes(record.id) && record.evidenceKind === "published_course_schedule" && record.reviewStatus !== "REJECTED").flatMap((record) => recordCodes(record).map((code) => ({ label: bounded(`${record.term} ${code}.${record.section} · ${record.title} · ${record.instructorName ?? "Instructor unrecorded"}`, 250), value: `Select historical source: ${record.id}; course code: ${code}.` }))).slice(0, 20);
}
