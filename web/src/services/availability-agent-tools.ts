import type { OpenRouterTool } from "@/integrations/openrouter";
import type { AgentClarification, PlanningAssistantInput } from "@/lib/planning-agent-types";
import { RoomAvailabilityQuerySchema, type RoomAvailabilityEvidence, type RoomAvailabilityQuery } from "@/lib/room-availability";

export const ROOM_AVAILABILITY_TOOL_NAME = "query_room_availability";
export const ROOM_AVAILABILITY_TOOL: OpenRouterTool = {
  type: "function",
  function: {
    name: ROOM_AVAILABILITY_TOOL_NAME,
    description: "Read observed 25Live availability for one room, one New York calendar date and one time interval. Use the latest explicit user fields. No academic term or CSV is needed. Set requireLive to true for an explicit live or real-time request. Ask the user if the room, date or time is missing or ambiguous.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        room: { type: "string", minLength: 1, maxLength: 64 },
        date: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
        startMinute: { type: "integer", minimum: 0, maximum: 1439 },
        endMinute: { type: "integer", minimum: 1, maximum: 1440 },
        requireLive: { type: "boolean" },
      },
      required: ["room", "date", "startMinute", "endMinute", "requireLive"],
      additionalProperties: false,
    },
  },
};

type Language = "en" | "zh";
type Interval = Pick<RoomAvailabilityQuery, "startMinute" | "endMinute">;

export function roomScheduleClarification(language: Language, conflictingSources = false): AgentClarification {
  if (conflictingSources) return {
    reason: "room_schedule",
    question: language === "zh" ? "请确认要查 25Live 实时状态，还是使用快照？" : "Should I check 25Live directly or use the snapshot?",
    choices: [],
  };
  return {
    reason: "room_schedule",
    question: language === "zh"
      ? "请确认一个房间、一个日期，以及明确的起止时间（纽约时间）。例如：SN011，2026-11-30，09:00–10:00。"
      : "Which room, calendar date and time interval in New York should I check? For example, SN011, 2026-11-30, 09:00–10:00.",
    choices: [],
  };
}

const NEW_YORK_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const ENGLISH_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTH_PATTERN = ENGLISH_MONTHS.map((month) => [month, month.slice(0, 3)]).flat().join("|");
const ENGLISH_DATE = new RegExp(String.raw`\b(${MONTH_PATTERN})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4})\b(?![-:\d]))?`, "giu");
const ENGLISH_SHORT_DATE_RANGE = new RegExp(String.raw`\b(?:${MONTH_PATTERN})\.?\s+\d{1,2}(?:st|nd|rd|th)?\b\s*([-–—/,]|\b(?:and|or|to|through)\b)\s*(\d{1,2}(?:st|nd|rd|th)?)\b(?!\s*[:\d]|\s*(?:[ap]\.?m\.?|o['’]clock)\b)`, "giu");
const CHINESE_SHORT_DATE_RANGE = /\d{1,2}\s*月\s*\d{1,2}\s*[日号號]?\s*(?:[-–—~～]|到|至|或)\s*\d{1,2}\s*[日号號]/u;
const ROOM = /(?<![a-z\d])(?:Sitterson(?:\s+Hall)?\s+\d{2,4}[a-z]?|(?:Fred\s+)?Brooks(?:\s+Building)?\s+\d{2,4}[a-z]?|(?:SN|FB)\s+\d{2,4}[a-z]?|[a-z]{2,8}(?:-[a-z]{2,8})?-?\d{2,4}[a-z]?)(?![a-z\d])/giu;
const CHINESE_PERIOD = "凌晨|早上|上午|中午|下午|傍晚|晚上";
const MERIDIEM = String.raw`[ap]\.?m\.?(?![a-z])`;
const CLOCK_TIME = String.raw`(?:(?:${CHINESE_PERIOD})\s*)?\d{1,2}(?::\d{2}|\s*[点點時时](?:\s*(?:半|\d{1,2}\s*分?))?)?(?:\s*${MERIDIEM})?`;
const TIME_RANGE = new RegExp(String.raw`(?<![a-z\d:])(${CLOCK_TIME})\s*(?:[-–—~～]|到|至|\bto\b)\s*(${CLOCK_TIME})(?![a-z\d:])`, "giu");
const STARTING_TIME_RANGE = new RegExp(`^${TIME_RANGE.source}`, "iu");
const CLOCK_MARKER = new RegExp(String.raw`[:点點时時]|(?:${CHINESE_PERIOD})|\d\s*${MERIDIEM}`, "iu");
const INDIVIDUAL_TIME = new RegExp(String.raw`\d{1,2}:\d{2}|\d\s*${MERIDIEM}|(?:${CHINESE_PERIOD})\s*\d|\d\s*[点點時时]|(?:\bor\b|或)\s*\d`, "iu");
const AVAILABILITY_WORDS = /空闲|空閒|有空|空(?:着)?吗|能(?:不能)?用(?:吗)?|(?:被|已)(?:预)?订|(?:被|已)?占用|有(?:课|预约|安排)吗|有(?:没有|什么)(?:课|活动|预约|安排)|\b(?:availability|available|free|occupied|vacant|busy|booked|reserved|reservations?|in use|what(?: is|\x27s) scheduled)\b/iu;
// Recognized room identifiers are replaced with "room" for subject checks.
const ROOM_USE_QUESTION = /\b(?:can|could|may)\s+(?:i|we)\s+use\s+(?:(?:the|this|that)\s+)?(?:room|classroom|space)\b|\b(?:room|classroom|space)\s+(?:is\s+)?open\b/iu;
const COURSE_SUBJECT = /(?:^\s*(?:any|available|open)|\b(?:find|list|show|search(?:\s+for)?|which|what|are(?:\s+there)?|is(?:\s+there)?))\s+(?:(?:me|all|the|any|an?|available|open|free|currently)\s+)*(?:[a-z]{2,8}\s*-?\d{2,4}\s+)?(?:sections?|courses?|classes)\b|\bconflicts?\s+(?:for|between)\s+(?:(?:course|section)s?\s+)?[a-z]{2,8}\s*-?\d{2,4}\b/iu;
const CONFLICT_WORDS = /冲突|衝突|\bconflicts?\b/iu;
const CONFLICT_FOLLOW_UP = /^(?:why\s+(?:is|was)\s+(?:it|(?:the|this)\s+room|(?:the|this|that)\s+time)\s+(?:busy|booked|occupied|unavailable|blocked)|(?:who\s+(?:booked|reserved)|what\s+is\s+blocking)\s+(?:it|(?:the|this)\s+room)|(?:为什么|為什麼)(?:(?:(?:这个|這個)?(?:[时時]段|房间|房間|教室)|这段时间|這段時間))?(?:会)?(?:冲突|衝突|被占用|没空)|谁(?:预约|预订|预定|占用)(?:了)?(?:这个房间|这个教室)?)[\s\p{P}]*$/iu;
const ROOM_WORDS = /教室|房间|房間|场地|場地|\b(?:room|classroom|space)s?\b/iu;
const ROOM_LABEL_BEFORE = /(?:教室|房间|房間|场地|場地|\b(?:room|classroom|space))(?:\s+(?:is|number)\b|[是为為])?\s*[:#]?\s*$/iu;
const ROOM_LABEL_AFTER = /^\s*(?:号|號)?(?:教室|房间|房間|场地|場地)/u;
const AVAILABILITY_WITHOUT_ROOM = /^\s*(?:please\s+)?(?:(?:check|show|verify)\s+(?:the\s+)?)?availability\b(?=\s*(?:on\b|at\b|today\b|tomorrow\b|[\d?.!,:;]|$))/iu;
const CANCEL_CHECK = /^\s*(?:(?:actually|no|sorry)[\s,]+)?(?:please\s+)?(?:cancel(?:\s+(?:it|(?:that|the|this)(?:\s+(?:availability(?:\s+check)?|check|lookup|query|request))?))?|never mind|stop checking|算了|不用查了|别查了|取消(?:这次|此次|刚才的)?(?:查询|检查)?)[\s.!?。！？]*$/iu;
const CORRECTION = /改(?:成|到|为|一下|查)|更(?:改|正)|换(?:成|到|个)|同(?:一|个)|[呢]\s*[?？]?$|^(?:那|如果)|\b(?:instead|actually|correction|change(?: it)? to|same (?:room|date|time)|what about|how about)\b/iu;
const LIVE_WORDS = /实时|實時|即時|即时|目前|当前|當前|现在|現在|\b(?:live|real[\s-]?time|right now|as\s+of\s+now|currently|(?:current|up-to-date)\s+(?:status|availability|25\s*live))\b/iu;
type SourceChoice = "live" | "snapshot" | "conflicting";
const EN_SOURCE_NEGATION = String.raw`\b(?:do not|don['’]t|not|never|without|no need (?:to|for)|no|skip|avoid|instead of|rather than)\s+(?:(?:directly\s+)?(?:use|using|check|checking|consult(?:ing)?|query(?:ing)?|rely(?:ing)? on)\s+)?(?:(?:a|the|any)\s+)?`;
const ZH_SOURCE_NEGATION = String.raw`(?:不(?:用|必|要|需要)?|别|別|无需|無需)(?:再|去|直接)?(?:使用|用|查(?:询|詢|看)?|看)?\s*`;
const NO_SNAPSHOT = new RegExp(String.raw`(?:${EN_SOURCE_NEGATION}(?:25\s*live\s+)?snapshots?\b|${ZH_SOURCE_NEGATION}(?:25\s*live\s*)?快照)`, "giu");
const NO_LIVE = new RegExp(String.raw`(?:${EN_SOURCE_NEGATION}(?:live|real[\s-]?time|25\s*live(?:\s+directly)?)\b|${ZH_SOURCE_NEGATION}(?:实时|實時|即时|即時|25\s*live))`, "giu");
const DIRECT_SOURCE = /\b25\s*live\s+directly\b|\bdirectly\s+(?:(?:from|in|on|check|query|consult|use)\s+)?25\s*live\b|直接\s*(?:从|從|在|用|使用|查(?:询|詢|看)?|访问|訪問)?\s*25\s*live|25\s*live\s*直接/iu;

const SNAPSHOT_REQUEST = /\b(?:use|using|check|consult|from|via|only|or|and)\s+(?:only\s+)?(?:(?:the|a)\s+)?(?:25\s*live\s+)?snapshots?\b|\bsnapshot\s+only\b|(?:用|查|看|从|從|仅|僅|或|和|还是|還是)\s*(?:25\s*live\s*)?快照|^\s*(?:(?:the\s+)?snapshot|快照)[\s\p{P}]*$/iu;

function sourceChoice(message: string): SourceChoice | null {
  // Remove excluded sources before looking for affirmative mentions of either source.
  const withoutExcludedSnapshot = message.replace(NO_SNAPSHOT, " ");
  const affirmative = withoutExcludedSnapshot.replace(NO_LIVE, " ");
  const namedSourceNormalized = affirmative.replace(/\b25\s+live\b/giu, "25Live");
  const live = withoutExcludedSnapshot !== message || DIRECT_SOURCE.test(affirmative) || LIVE_WORDS.test(namedSourceNormalized);
  const snapshot = affirmative !== withoutExcludedSnapshot || SNAPSHOT_REQUEST.test(affirmative);
  if (live && snapshot) return "conflicting";
  if (live) return "live";
  return snapshot ? "snapshot" : null;
}
const UNSUPPORTED_DATE = /今(?:早|晚|晨)|后天|後天|最近|本(?:周|週)|下(?:周|週)|\d{1,4}[/.]\d{1,2}|\b(?:yesterday|tonight|(?:this|next) (?:week|month))\b/iu;
const WEEKDAY = /(?:星期|周|週)([日天一二三四五六])|\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/giu;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const ALTERNATIVE = /或|\bor\b/iu;
const TIME_PART = /凌晨|早上|上午|中午|下午|傍晚|晚上|晚一点|早一点|\b(?:morning|afternoon|evening|noon|midnight|later|earlier)\b/iu;
const NON_NEW_YORK_ZONE = /\b(?:UTC|GMT|PST|PDT|PT|CST|CDT|CT|MST|MDT|MT|CET|CEST|BST|JST|KST|IST|HKT|SGT|AEST|AEDT|NZST|NZDT)\b|\d:\d{2}Z\b|\b(?:Africa|America|Antarctica|Asia|Atlantic|Australia|Europe|Indian|Pacific)\/(?!New_York\b)|\b(?:Pacific|Mountain|Central|Atlantic|California|my|local)\s+(?:(?:standard|daylight)\s+)?time\b|(?:北京|中国|香港|台北|当地|伦敦|加州|太平洋|日本|东京|東京)(?:时间|時間)/iu;
const TRAILING_ZONE = /^\s*\(?\s*(?:in\s+)?((?:[a-z][a-z-]*\s+){1,4})time\b/iu;
const TRAILING_ZONE_CODE = /^\s*\(?\s*([A-Z]{2,6})\b/u;
const NEW_YORK_ZONE_CODE = /^(?:ET|EST|EDT)$/u;
const CLOCK_REMAINDER = /^\s*(?:[.:]\d|[点點时時分秒半刻差过過多一二两兩三四五六七八九十零〇]|\d+\s*(?:分|秒|刻))/u;
const TRAILING_NUMERIC_OFFSET = /^\s*\(?\s*[+−-]\s*\d{2}(?::?\d{2})?(?![\d:])/u;
const KNOWN_TIME_QUALIFIER = /^(?:new york|eastern(?: standard| daylight)?|real)$/iu;

function hasShortEnglishDateRange(message: string) {
  for (const { index, 0: span, 1: separator, 2: day } of message.matchAll(ENGLISH_SHORT_DATE_RANGE)) {
    // A comma can separate one date from an explicit time range, as in "Dec 1, 9 to 10 a.m."
    if (separator !== ",") return true;
    const range = STARTING_TIME_RANGE.exec(message.slice(index + span.length - day.length));
    if (!range || !(CLOCK_MARKER.test(range[1]) || CLOCK_MARKER.test(range[2]))) return true;
  }
  return false;
}

function weekdayMatches(date: string, cue: RegExpMatchArray) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const [, chinese, english] = cue;
  return chinese ? weekday === ("日一二三四五六".indexOf(chinese === "天" ? "日" : chinese))
    : WEEKDAYS[weekday] === english.toLowerCase();
}

function dateFields(message: string, today: string, allowRelative: boolean) {
  const dates: string[] = [];
  const add = (year: string, month: string, day: string) => {
    dates.push(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`);
    return " ";
  };
  const year = today.slice(0, 4);
  const remaining = message
    .replace(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/gu, (_match, y, m, d) => add(y, m, d))
    .replace(/(?<!\d)(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号號]/gu, (_match, y, m, d) => add(y ?? year, m, d))
    .replace(ENGLISH_DATE, (_match, m: string, d: string, y?: string) => {
      const month = ENGLISH_MONTHS.findIndex((name) => name.toLowerCase().startsWith(m.toLowerCase())) + 1;
      return add(y ?? year, String(month), d);
    })
    .replace(/\b(?:the\s+)?day\s+(?:after\s+tomorrow|before\s+yesterday)\b/giu, () => {
      dates.push("");
      return " ";
    })
    .replace(/今天|今日|明天|明日|\b(?:today|tomorrow)\b/giu, (match) => {
      const tomorrow = /明|tomorrow/iu.test(match);
      const date = new Date(`${today}T00:00:00Z`);
      if (tomorrow) date.setUTCDate(date.getUTCDate() + 1);
      dates.push(allowRelative ? date.toISOString().slice(0, 10) : "");
      return " ";
    });
  const unique = [...new Set(dates)];
  const date = unique.length === 1 ? unique[0] || null : null;
  const weekdays = [...remaining.matchAll(WEEKDAY)];
  const ambiguous = unique.length > 1 || UNSUPPORTED_DATE.test(remaining) ||
    hasShortEnglishDateRange(message) || CHINESE_SHORT_DATE_RANGE.test(message) ||
    (weekdays.length > 0 && (!date || ALTERNATIVE.test(remaining) || weekdays.some((cue) => !weekdayMatches(date, cue))));
  return { supplied: dates.length > 0 || ambiguous, date: ambiguous ? null : date, remaining };
}

function minute(raw: string, sharedPeriod?: string): number | null {
  const period = raw.match(new RegExp(CHINESE_PERIOD, "u"))?.[0]
    ?? raw.match(new RegExp(MERIDIEM, "iu"))?.[0]
    ?? sharedPeriod;
  const [hour, minutes = raw.includes("半") ? 30 : 0] = [...raw.matchAll(/\d+/gu)].map(([number]) => Number(number));
  if (!Number.isInteger(hour) || hour > 24 || minutes > 59 || (hour === 24 && minutes !== 0)) return null;
  if (!period) return hour * 60 + minutes;
  if (hour > 12 || (hour < 1 && period !== "凌晨")) return null;
  const pm = /^(?:[pP]|中午|下午|傍晚|晚上)/u.test(period);
  return (hour % 12 + (pm ? 12 : 0)) * 60 + minutes;
}

function timeField(message: string) {
  const ranges: { start: string; end: string }[] = [];
  let unsupportedClock = NON_NEW_YORK_ZONE.test(message);
  const remaining = message.replace(TIME_RANGE, (match: string, start: string, end: string, offset: number) => {
    ranges.push({ start, end });
    const suffix = message.slice(offset + match.length);
    const trailingZone = suffix.match(TRAILING_ZONE)?.[1].trim();
    const zoneCode = suffix.match(TRAILING_ZONE_CODE)?.[1];
    if (CLOCK_REMAINDER.test(suffix) || TRAILING_NUMERIC_OFFSET.test(suffix) ||
      (trailingZone && !KNOWN_TIME_QUALIFIER.test(trailingZone)) || (zoneCode && !NEW_YORK_ZONE_CODE.test(zoneCode))) {
      unsupportedClock = true;
    }
    return " ";
  });
  if (!ranges.length) return { supplied: unsupportedClock || INDIVIDUAL_TIME.test(message) || TIME_PART.test(message), interval: null, remaining };
  const [{ start, end }] = ranges;
  const intervalHasClock = CLOCK_MARKER.test(start) || CLOCK_MARKER.test(end);
  if (ranges.length !== 1 || !intervalHasClock || INDIVIDUAL_TIME.test(remaining) || unsupportedClock) {
    return { supplied: true, interval: null, remaining };
  }
  const period = new RegExp(String.raw`(?:${CHINESE_PERIOD}|${MERIDIEM})`, "iu");
  const startMinute = minute(start, end.match(period)?.[0]);
  const endMinute = minute(end, start.match(period)?.[0]);
  return { supplied: true, interval: startMinute !== null && endMinute !== null && startMinute < endMinute ? { startMinute, endMinute } : null, remaining };
}

function suppliedFields(raw: string, today: string, allowRelative: boolean) {
  const message = raw.normalize("NFKC");
  const date = dateFields(message, today, allowRelative);
  const rooms = new Set<string>();
  const afterRooms = date.remaining.replace(ROOM, (candidate: string, offset: number) => {
    const parsed = RoomAvailabilityQuerySchema.shape.room.safeParse(candidate);
    if (!parsed.success) return candidate;
    // Longer letter prefixes also identify courses, such as COMP110. Require a room label for those.
    if (!/^[A-Z]{2,3}\d/u.test(parsed.data) &&
      !ROOM_LABEL_BEFORE.test(date.remaining.slice(0, offset)) &&
      !ROOM_LABEL_AFTER.test(date.remaining.slice(offset + candidate.length))) return candidate;
    rooms.add(parsed.data);
    return " room ";
  });
  const time = timeField(afterRooms);
  const source = sourceChoice(message);
  const room = rooms.size === 1 ? [...rooms][0] : null;
  const hasScheduleField = rooms.size > 0 || date.supplied || time.supplied || source !== null;
  const remaining = time.remaining
    .replace(/^\s*(?:no|sorry)\s*[,，]/iu, " ")
    .replace(/\b(?:at|on)\b|在|于|於/giu, " ");
  const unlabelled = rooms.size
    ? remaining.replace(/\b(?:the\s+)?(?:room|classroom)(?:\s+is)?\b|(?:房间|房間|教室)(?:是|为|為)?/giu, " ")
    : remaining;
  const fieldOnly = hasScheduleField && /^[\s\p{P}]*$/u.test(unlabelled);
  const namedSource = /\b25\s*live\b/iu.test(message);
  const roomTarget = rooms.size > 0 || namedSource || ROOM_WORDS.test(message);
  const courseSubject = COURSE_SUBJECT.test(afterRooms);
  const roomIntent = ROOM_USE_QUESTION.test(afterRooms) || (AVAILABILITY_WORDS.test(message) && (roomTarget || AVAILABILITY_WITHOUT_ROOM.test(message))) ||
    (CONFLICT_WORDS.test(message) && (rooms.size > 0 || namedSource || (roomTarget && (date.supplied || time.supplied))));
  const correction = CORRECTION.test(message);
  return { room, hasRoom: rooms.size > 0, date, time, source, intent: !courseSubject && roomIntent, courseSubject, correction, fieldOnly, hasScheduleField };
}

export interface GroundedRoomSchedule {
  recognized: boolean;
  cancelled: boolean;
  conflictingSources: boolean;
  query: RoomAvailabilityQuery | null;
  today: string;
}

/** History can supply unchanged fields only during an ongoing room query. Assistant content cannot supply fields. */
export function groundRoomSchedule(body: PlanningAssistantInput, now = new Date()): GroundedRoomSchedule {
  const today = NEW_YORK_DATE.format(now);
  const prior = (body.history ?? []).filter((turn) => turn.role === "user").map((turn) => turn.content);
  const latest = suppliedFields(body.message, today, true);
  let active = false;
  let cancelled = false;
  let room: string | null = null;
  let date: string | null = null;
  let interval: Interval | null = null;
  let source: SourceChoice = "snapshot";
  for (const [index, message] of [...prior, body.message].entries()) {
    const fields = index === prior.length ? latest : suppliedFields(message, today, false);
    cancelled = active && CANCEL_CHECK.test(message.normalize("NFKC"));
    const followup: boolean = active && !cancelled && !fields.courseSubject &&
      ((fields.correction && fields.hasScheduleField) || fields.fieldOnly || (fields.source !== null && !fields.intent) ||
        (!fields.hasScheduleField && CONFLICT_FOLLOW_UP.test(message.normalize("NFKC").trim())));
    if (!followup) {
      room = null;
      date = null;
      interval = null;
      source = "snapshot";
    }
    active = !cancelled && (fields.intent || followup);
    if (fields.hasRoom) room = fields.room;
    if (fields.date.supplied) date = fields.date.date;
    if (fields.time.supplied) interval = fields.time.interval;
    if (fields.source !== null) source = fields.source;
  }
  const validated = RoomAvailabilityQuerySchema.safeParse({ room, date, ...interval, requireLive: source === "live" });
  const conflictingSources = source === "conflicting";
  return { recognized: active || cancelled, cancelled, conflictingSources, query: active && !conflictingSources && validated.success ? validated.data : null, today };
}

export function matchesRoomSchedule(requested: RoomAvailabilityQuery, grounded: RoomAvailabilityQuery): boolean {
  return requested.room === grounded.room && requested.date === grounded.date &&
    requested.startMinute === grounded.startMinute && requested.endMinute === grounded.endMinute;
}

function formatTimeRange(startMinute: number, endMinute: number): string {
  const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  return `${clock(startMinute)}–${clock(endMinute)}`;
}

const UNKNOWN_REASONS: Partial<Record<RoomAvailabilityEvidence["reason"], [string, string]>> = {
  source_unconfigured: ["A 25Live snapshot has not been configured.", "尚未配置 25Live 快照。"],
  source_unreadable: ["The configured 25Live snapshot could not be read.", "暂时无法读取已配置的 25Live 快照。"],
  source_invalid: ["The configured 25Live snapshot could not be validated.", "已配置的 25Live 快照未通过验证。"],
  source_too_large: ["The configured 25Live snapshot exceeds the supported size.", "已配置的 25Live 快照超过支持的数据大小。"],
  snapshot_stale: ["The 25Live snapshot is too old to answer this request.", "25Live 快照已过期，无法用于本次查询。"],
  live_unavailable: ["Live 25Live availability is unavailable.", "当前无法查询 25Live 的实时状态。"],
  room_not_in_snapshot: ["The requested room is absent from the 25Live snapshot.", "25Live 快照未包含该房间。"],
  outside_snapshot_scope: ["The requested date or time is outside the captured scope.", "所查日期或时段超出快照的采集范围。"],
  snapshot_scope_unverified: ["The snapshot does not establish that the requested interval was observed.", "无法确认快照覆盖所查询的时段。"],
};

export function formatAvailabilityAnswer(evidence: RoomAvailabilityEvidence, language: Language): string {
  const t = (en: string, zh: string) => language === "zh" ? zh : en;
  const { query, source, status, conflicts, omittedConflicts, reason } = evidence;
  const subject = `${query.room} · ${query.date} · ${formatTimeRange(query.startMinute, query.endMinute)}`;
  const opening = status === "busy"
    ? t("The 25Live snapshot records a conflict.", "25Live 快照记录到冲突。")
    : status === "no_conflict_in_snapshot"
      ? t("No conflict was recorded in the 25Live snapshot.", "25Live 快照中没有记录到冲突。")
      : t("Availability is unknown.", "无法确认房间是否空闲。");
  const parts = [`${subject} (${t("New York time", "纽约时间")}). ${opening}`];
  const reasonCopy = UNKNOWN_REASONS[reason];
  if (status === "unknown" && reasonCopy) parts.push(t(...reasonCopy));
  for (const event of conflicts.slice(0, 3)) {
    const label = event.visibility === "visible"
      ? event.label.replace(/\s+/gu, " ")
      : event.visibility === "private" ? t("Private reservation", "私密预约") : t("Undisclosed reservation", "未公开的预约");
    const block = formatTimeRange(event.startMinute, event.endMinute);
    const includesHolds = event.eventStartMinute !== event.startMinute || event.eventEndMinute !== event.endMinute;
    let when = "";
    if (event.eventStartMinute === event.eventEndMinute) {
      when = t(" (event occurs outside this dated slice)", "（活动本身发生在其他日期）");
    } else if (includesHolds) {
      const eventTime = formatTimeRange(event.eventStartMinute, event.eventEndMinute);
      when = t(` (event ${eventTime}, with additional hold time)`, `（活动 ${eventTime}，另有占用时间）`);
    }
    parts.push(t(`${label} blocks ${block}${when}.`, `${label} 占用 ${block}${when}。`));
  }
  const remaining = Math.max(0, conflicts.length - 3) + omittedConflicts;
  if (remaining) parts.push(t(`${remaining} additional conflicts were recorded.`, `另有 ${remaining} 条已记录的冲突。`));
  if (source.capturedAt) parts.push(t(`Snapshot captured ${source.capturedAt}. Coverage is incomplete.`, `快照采集于 ${source.capturedAt}，覆盖范围有限。`));
  parts.push(t("Recheck live in 25Live before making a reservation.", "预约前请在 25Live 实时复核。"));
  return parts.join("\n\n");
}
