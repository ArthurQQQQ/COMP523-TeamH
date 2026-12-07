"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PlanningAssistantResult } from "@/lib/planning-agent-types";
import { isPlanningAssistantResult } from "@/lib/planning-response";
import { formatTimeRange } from "@/lib/scheduling";
import { downloadReview } from "@/lib/planning-export";
import { parseCourseRoomDraft } from "@/lib/course-room-draft";
import { CourseResults, ConflictResults, RoomStats, PlanningInsights, TeachingHistoryResults, HistoricalEvidenceResults } from "./AssistantEvidence";
import { RoomAvailabilityEvidence, RoomAvailabilitySearchResults } from "./RoomAvailabilityEvidence";
import CourseConflictRecovery from "./CourseConflictRecovery";
import SchedulingCaseDraft from "./SchedulingCaseDraft";
import SchedulingRequests from "./SchedulingRequests";
import { agentStarterPrompt, withWorkspaceTerm, workspaceTermPrefix, type StarterCourse } from "@/lib/agent-workspace-context";
import { termLabel } from "@/lib/plan";
import { groundRoomAvailabilitySearch, groundRoomSchedule } from "@/services/availability-agent-tools";

type Connection = { mode: "tools" | "model"; model: string | null };
type Task = "chat" | "plan" | "search" | "conflicts" | "course-conflict" | "rooms" | "history";
type ChatTurn = { id: number; request: string; result: PlanningAssistantResult };
const MAX_CSV_BYTES = 100_000;
const MAX_MESSAGE_LENGTH = 4_000;
const MAX_CHAT_TURNS = 6;
const PREVIEW_MESSAGE = "Preview room assignments for the attached course CSV.";
const chatPrompts = [
  { kind: "availability", label: "Find a room", prefix: "Check room availability for", hint: "Ask when a room is free, or search by dates and seat count.", placeholder: "When is SN011 next free for 30 minutes?" },
  { kind: "courses", label: "Find a course", prefix: "Find stored courses for", hint: "Enter a course code, Class Number or topic. Add a term if known.", placeholder: "For example: COMP 211, 2026FA" },
  { kind: "conflicts", label: "Explain a conflict", prefix: "Explain schedule conflicts for", hint: "Enter a course and term to compare dates and check same-time room options.", placeholder: "For example: COMP 301-001, 2026FA" },
  { kind: "plan", label: "Plan rooms", prefix: "Draft room assignments using recorded instructor preferences and history for", hint: "Enter the courses or term to draft rooms from recorded preferences and history.", placeholder: "For example: COMP 541, 2027SP" },
] as const;
type ChatPrompt = { kind: typeof chatPrompts[number]["kind"]; label: string; prefix: string; hint: string; placeholder: string };
const toolsPlanPrompt: ChatPrompt = {
  kind: "plan", label: "Plan rooms", prefix: "",
  hint: "Enter one course, its term, class size, meeting days, times, and dates. Edit the example to get started.",
  placeholder: "Find the best room for COMP 541 in Spring 2027. It has 20 students and meets Mondays, Wednesdays, and Fridays from 1:25 PM to 2:15 PM, 2027-01-11 to 2027-01-15.",
};
const focusStyle = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]";

function errorMessage(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const payload = value as { error?: unknown; message?: unknown };
  if (typeof payload.error === "string") return payload.error;
  if (payload.error && typeof payload.error === "object" && "message" in payload.error && typeof payload.error.message === "string") return payload.error.message;
  return typeof payload.message === "string" ? payload.message : null;
}

function isConnection(value: unknown): value is Connection {
  if (!value || typeof value !== "object") return false;
  const config = value as Partial<Connection>;
  return (config.mode === "tools" || config.mode === "model") && (config.model === null || typeof config.model === "string");
}

function PromptIcon({ kind }: { kind: typeof chatPrompts[number]["kind"] }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "availability" ? <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5M8 8h5m-5 4h3"/></>
      : kind === "courses" ? <><path d="M3 5c4-2 7-2 9 0 2-2 5-2 9 0v15c-4-2-7-2-9 0-2-2-5-2-9 0V5Z"/><path d="M12 5v15"/></>
      : kind === "conflicts" ? <><path d="m12 3 9 17H3L12 3Z"/><path d="M12 9v4m0 3h.01"/></>
        : <><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M7 2v4m10-4v4M3 10h18m-13 5 3 3 5-5"/></>}
  </svg>;
}

function conversationText(result: PlanningAssistantResult): string {
  if (result.availability || result.availabilitySearch) return "A source-scoped room availability check was completed. Read the source again for any new request.";
  const clarification = result.clarification;
  return [result.explanation, clarification?.question, ...(clarification?.choices?.map((choice) => `${choice.label}: ${choice.value}`) ?? [])].filter(Boolean).join("\n").slice(0, MAX_MESSAGE_LENGTH);
}

function isAvailabilityMessage(message: string, turns: ChatTurn[]): boolean {
  return groundRoomAvailabilitySearch(message).recognized || groundRoomSchedule({ message, history: turns.map(turn => ({ role: "user" as const, content: turn.request })) }).recognized;
}

function hasStructuredEvidence(result: PlanningAssistantResult): boolean {
  return Boolean(result.preview || result.courses || result.conflicts || result.roomStats || result.terms || result.instructors || result.teachingHistory || result.historicalEvidence || result.availability || result.availabilitySearch);
}

export function AssistantAnswer({ result, canRequestReview = false, canOpenBooking = false }: { result: PlanningAssistantResult; canRequestReview?: boolean; canOpenBooking?: boolean }) {
  const preview = result.preview;
  const warnings = [...new Set([...result.warnings, ...(preview?.plan.warnings ?? [])])];
  const issues = result.conflicts ? result.conflicts.counts.overlap + result.conflicts.counts.possibleDuplicate + result.conflicts.counts.sourceDisagreement : 0;
  const hasStructuredResult = hasStructuredEvidence(result);
  const availability = result.availability;
  const headline = result.clarification
    ? result.clarification.reason === "term" ? "Choose a term" : result.clarification.reason === "instructor_selection" ? "Choose an instructor" : result.clarification.reason === "room_schedule" ? "Room and time needed" : result.clarification.reason === "missing_schedule" ? "Course details needed" : "Confirm the courses"
    : result.availability || result.availabilitySearch ? "Room availability"
      : preview ? `${preview.plan.summary.proposed} ${preview.plan.summary.proposed === 1 ? "room" : "rooms"} proposed`
      : issues ? `${issues} ${issues === 1 ? "issue" : "issues"} to review`
        : result.courses ? `${result.courses.total}${result.courses.truncated ? "+" : ""} ${result.courses.total === 1 && !result.courses.truncated ? "course" : "courses"} found`
          : result.conflicts ? "No flagged conflicts"
            : result.roomStats ? `${result.roomStats.totalRooms} ${result.roomStats.totalRooms === 1 ? "room" : "rooms"} recorded`
              : result.historicalEvidence ? `${result.historicalEvidence.matchedTotal} history sources found`
                : result.teachingHistory ? "Teaching history reviewed"
                : result.instructors ? `${result.instructors.instructors.length} ${result.instructors.instructors.length === 1 ? "instructor" : "instructors"} found`
                : result.terms ? `${result.terms.terms.length} ${result.terms.terms.length === 1 ? "term" : "terms"} available`
                  : "Assistant response";
  const needsReview = Boolean(issues || preview?.plan.summary.unassigned || result.clarification);
  const supportingDetails = <div className="assistant-supporting-details">
    {preview && <><div className="assistant-plan-actions"><button type="button" aria-label="Download CSV" onClick={() => downloadReview(preview, "csv")} className="ui-button">Download CSV</button><button type="button" aria-label="Download JSON" onClick={() => downloadReview(preview, "json")} className="ui-button">Download JSON</button></div><details className="assistant-evidence"><summary className={focusStyle}>Preferences and fairness</summary><div className="assistant-evidence-body"><PlanningInsights preview={preview}/></div></details></>}
    {result.terms && <details className="assistant-evidence"><summary className={focusStyle}>Available terms</summary><section aria-label="Available planning terms" className="assistant-evidence-body space-y-2 text-sm">{result.terms.terms.length ? <ul className="space-y-2">{result.terms.terms.map((item) => <li key={item.term} className="flex flex-wrap justify-between gap-2 border-b border-[var(--rule)] pb-2"><span>{item.term}</span><span className="text-[var(--secondary)]">{item.count} courses</span></li>)}</ul> : <p className="text-[var(--secondary)]">No courses have been imported. Ask an administrator to import an approved data source.</p>}</section></details>}
    {result.instructors && <details className="assistant-evidence"><summary className={focusStyle}>Instructor preferences and history</summary><section aria-label="Instructor preference evidence" className="assistant-evidence-body space-y-3 text-sm">{result.instructors.instructors.length ? result.instructors.instructors.map((instructor) => <article key={instructor.id} className="assistant-instructor-record space-y-2"><h5 className="font-semibold">{instructor.name}</h5><p className="text-sm leading-6 text-[var(--secondary)]">Preferred rooms: {instructor.preferredRoomNames?.join(", ") || (instructor.preferredRoomIds.length ? "Recorded; see the source details" : "Not recorded")}<br/>Preferred building: {instructor.preferredBuilding || "Not recorded"}<br/>Required features: {instructor.requiredFeatures.join(", ") || "Not recorded"}<br/>Historical preference misses: {instructor.historyMisses}</p><details className="text-xs leading-5 text-[var(--secondary)]"><summary className={focusStyle}>Record identifiers</summary><p className="mt-2 break-all">Instructor ID: {instructor.id}<br/>Preferred room IDs: {instructor.preferredRoomIds.join(", ") || "Not recorded"}</p></details></article>) : <p className="text-[var(--secondary)]">No matching instructor profiles. Search by name, or add explicit preferences under Courses.</p>}</section></details>}
    {warnings.length > 0 && <section aria-label="Review notes"><h5>Review notes</h5><ul className="mt-2 list-disc space-y-2 pl-4">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></section>}
    {hasStructuredResult && !result.availability && !result.availabilitySearch && <section><h5>Full explanation</h5><p className="assistant-explanation whitespace-pre-wrap break-words">{result.explanation}</p></section>}
    {preview && <details className="assistant-evidence"><summary className={focusStyle}>Data sources and coverage</summary><div className="assistant-evidence-body text-sm leading-6 text-[var(--secondary)]"><p>Google Calendar: {preview.sources.googleCalendarMode}<br/>25Live: {preview.sources.twentyFiveLiveMode === "file" ? "ITS export snapshot" : preview.sources.twentyFiveLiveMode}{preview.sources.lastDepartmentTableImport ? <><br/>Department table snapshot imported {new Date(preview.sources.lastDepartmentTableImport).toLocaleString()}</> : null}<br/>Generated {new Date(preview.generatedAt).toLocaleString()}</p><p className="mt-2">Configured sources and recorded syncs do not prove complete coverage.</p><ul className="mt-2 space-y-2">{preview.coverage.map((item, index) => <li key={index} className="break-words">{item.roomName} · {item.from} to {item.to}: coverage unknown. {item.reason}<span className="mt-1 block break-all text-xs">{item.requestId}</span></li>)}</ul></div></details>}
    {result.activity.length > 0 && <section><h5>Tool activity</h5><ul className="assistant-evidence-body space-y-2 text-xs text-[var(--secondary)]">{result.activity.map((item, index) => <li key={index} className="break-words">{item.tool === "check_conflict_alternatives" ? "Check same-time classrooms" : item.tool === "query_room_availability" ? "Check room availability" : item.tool === "preview_semester_plan" || item.tool === "preview_stored_courses" ? "Generate a room draft" : item.tool === "list_rooms" ? "Read room inventory" : item.tool === "search_courses" ? "Search courses" : item.tool === "list_terms" ? "Read available terms" : item.tool === "review_conflicts" ? "Review conflict sources" : item.tool === "search_instructors" ? "Read instructor profiles" : item.tool === "lookup_teaching_history" ? "Read verified teaching history" : item.tool === "search_teaching_evidence" ? "Search teaching history" : item.tool === "preview_historical_course" ? "Preview a historical course for a new term" : item.tool} · {item.status === "complete" ? "Completed" : "Failed"}</li>)}</ul></section>}
  </div>;
  return <div className="assistant-answer space-y-5">
    <div className={`assistant-answer-heading ${result.availability || result.availabilitySearch ? "sr-only" : ""}`}><h3 aria-label="Assistant response" className="assistant-answer-title" data-tone={needsReview ? "warning" : "default"}>{headline}</h3><span className="assistant-draft-label result-status">{preview ? "Review draft" : "Read-only result"}</span></div>
    {!hasStructuredResult && <p className="assistant-explanation whitespace-pre-wrap break-words">{result.explanation}</p>}
    {result.availabilitySearch && <RoomAvailabilitySearchResults evidence={result.availabilitySearch} explanation={result.explanation} canOpenBooking={canOpenBooking}/>}
    {availability && <RoomAvailabilityEvidence evidence={availability} explanation={result.explanation}>{supportingDetails}</RoomAvailabilityEvidence>}
    {canOpenBooking && availability?.status === "no_conflict_in_snapshot" && <a className="ui-button"
      href={`/?${new URLSearchParams({ bookRoom: availability.query.room, bookDate: availability.query.date,
        bookStart: String(availability.query.startMinute), bookEnd: String(availability.query.endMinute) })}#schedule`}>Open booking form</a>}
    {canRequestReview && availability && availability.status !== "no_conflict_in_snapshot" && <SchedulingCaseDraft
      subject={{ kind: "room", ...availability.query, requestedOutcome: availability.status === "busy" ? "ALTERNATIVES" : "VERIFY" }}/>}
    {result.conflictOptions && <CourseConflictRecovery options={result.conflictOptions} canRequestReview={canRequestReview}/>}
    {preview && <>

      {preview.plan.assignments.length > 0 && <section aria-label="Proposed rooms" className="assistant-proposals">
        <h4 className="font-semibold">Proposed rooms</h4>
        <ul className="assistant-assignments">
          {preview.plan.assignments.map((item) => <li key={item.request.id} className="assistant-assignment">
            <div className="assistant-assignment-heading"><p className="min-w-0 break-words font-medium">{item.request.title}</p><span className="assistant-room-label result-accent">{item.room.name}</span></div>
            <p className="assistant-assignment-meta">{item.request.enrollment} students · {item.request.days.join("/")} {formatTimeRange(item.request.startMinute, item.request.endMinute)}<br/>{item.request.startDate} to {item.request.endDate}</p>
            <details className="assistant-proposal-reasons"><summary className={focusStyle}>Why this room?</summary><ul className="mt-2 list-disc space-y-1 pl-4">{item.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul><p className="mt-2 break-all text-xs text-[var(--secondary)]">Course record: {item.request.id}</p></details>
          </li>)}
        </ul>
      </section>}
      {preview.plan.unassigned.length > 0 && <section aria-label="Unassigned courses" className="assistant-unassigned notice notice-warning"><h4 className="font-semibold">Needs a room ({preview.plan.summary.unassigned})</h4><ul className="mt-3 space-y-4 text-sm">{preview.plan.unassigned.map((item) => <li key={item.request.id}><p className="break-words font-medium">{item.request.title}</p><ul className="mt-1 list-disc space-y-1 pl-4">{item.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul></li>)}</ul></section>}
      <p className="assistant-draft-notice">Draft only. No rooms reserved. Verify availability and term coverage.</p>
    </>}
    {result.courses && (preview ? <details className="assistant-evidence"><summary className={focusStyle}>Selected courses and meetings ({result.courses.total})</summary><div className="assistant-evidence-body"><CourseResults result={result.courses}/></div></details> : <CourseResults result={result.courses}/>)}
    {result.conflicts && (result.courses && !issues ? <details className="assistant-evidence"><summary className={focusStyle}>No flagged conflicts in stored records</summary><div className="assistant-evidence-body"><ConflictResults result={result.conflicts}/></div></details> : <ConflictResults result={result.conflicts}/>)}
    {result.roomStats && <RoomStats result={result.roomStats}/>}
    {result.historicalEvidence && <HistoricalEvidenceResults result={result.historicalEvidence}/>}
    {result.teachingHistory && <TeachingHistoryResults result={result.teachingHistory}/>}
    {!result.availability && !result.availabilitySearch && (hasStructuredResult || warnings.length > 0 || result.activity.length > 0) && <details className="assistant-evidence assistant-result-details"><summary className={focusStyle}>Details</summary>{supportingDetails}</details>}
  </div>;
}
export default function AgentAssistant({ canEdit, canUseAgent = canEdit, canPlan = canEdit, canRequestReview = false, contextTerm, starterCourse, starterPlanTerm }: {
  canEdit: boolean; canUseAgent?: boolean; canPlan?: boolean; canRequestReview?: boolean; contextTerm?: string; starterCourse?: StarterCourse; starterPlanTerm?: string;
}) {
  const [message, setMessage] = useState("");
  const [csv, setCsv] = useState("");
  const [action, setAction] = useState<Task>("chat");
  const [guide, setGuide] = useState<ChatPrompt | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [policy, setPolicy] = useState<"balanced" | "continuity" | "teaching-continuity" | "historical-evidence">("balanced");
  const [connection, setConnection] = useState<Connection | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectionRevision, setConnectionRevision] = useState(0);
  const [result, setResult] = useState<PlanningAssistantResult | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [contextTrimmed, setContextTrimmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const turnId = useRef(0);
  const messageField = useRef<HTMLTextAreaElement | null>(null);
  const submitButton = useRef<HTMLButtonElement | null>(null);
  const csvField = useRef<HTMLTextAreaElement | null>(null);
  const csvDisclosure = useRef<HTMLDetailsElement | null>(null);
  const conversationLog = useRef<HTMLDivElement | null>(null);
  const usesCsv = action === "plan";
  const hasTermFilter = action === "search" || action === "history" || action === "course-conflict";
  const requiresMessage = hasTermFilter || action === "chat";
  const draftRequest = action === "chat" && guide?.prefix && message.trim() ? `${guide.prefix}: ${message.trim()}` : message;
  const canUseChatTools = (request: string) => isAvailabilityMessage(request, turns) || (canPlan && parseCourseRoomDraft(request) !== null);
  const canChat = connection?.mode === "model" || (connection?.mode === "tools" && canUseChatTools(draftRequest));
  // Keep the server-rendered composer inert until the client has connected its handlers.
  // Otherwise early input can be lost when hydration applies the initial empty draft.
  const connecting = !connection && !connectionError;
  const messageLimit = hasTermFilter ? 200 : MAX_MESSAGE_LENGTH;
  const contextReserve = action === "chat" && !turns.length ? workspaceTermPrefix(contextTerm).length : 0;
  const inputLimit = messageLimit - (action === "chat" && guide?.prefix ? guide.prefix.length + 2 : 0) - contextReserve;
  const starter = connection && action === "chat" && !turns.length && !guide && !message && !pendingMessage && !loading
    ? agentStarterPrompt(connection.mode, starterCourse, canPlan ? starterPlanTerm : undefined, canRequestReview)
    : null;

  useEffect(() => {
    if (!canUseAgent) return;
    const request = new AbortController();
    const load = async () => {
      try {
        const response = await fetch("/api/planning/assistant", { signal: request.signal, cache: "no-store" });
        const payload: unknown = await response.json().catch(() => null);
        if (request.signal.aborted) return;
        if (!response.ok) throw new Error(errorMessage(payload) ?? `Assistant status is unavailable (HTTP ${response.status}).`);
        if (!isConnection(payload)) throw new Error("Assistant status could not be read. Try again.");
        setConnection(payload); setConnectionError(null);
      } catch (err) {
        if (request.signal.aborted) return;
        setConnection(null); setConnectionError(err instanceof Error ? err.message : "Assistant status is unavailable. Try again.");
      }
    };
    void load();
    return () => request.abort();
  }, [canUseAgent, connectionRevision]);

  useEffect(() => () => { revision.current += 1; controller.current?.abort(); }, [canUseAgent]);

  useEffect(() => {
    const log = conversationLog.current;
    const latest = log?.querySelector<HTMLElement>(".assistant-turn:last-child");
    if (log && latest) log.scrollTop += latest.getBoundingClientRect().top - log.getBoundingClientRect().top - 4;
  }, [turns]);

  const invalidate = () => {
    revision.current += 1;
    controller.current?.abort(); controller.current = null;
    setResult(null); setError(null); setLoading(false); setPendingMessage(null);
  };
  const updateMessage = (next: string) => { invalidate(); setMessage(next); };
  const chooseTask = (next: Task) => { if (next === "plan" && !canPlan) return; invalidate(); setGuide(null); setAction(next); setToolsOpen(next !== "chat"); };
  const useStarter = () => {
    if (!starter) return;
    if (starter.action === "chat") {
      updateMessage(starter.text);
      messageField.current?.focus();
      return;
    }
    chooseTask(starter.action);
    const opensCourseField = starter.action === "search" || starter.action === "course-conflict";
    if (opensCourseField) {
      setMessage(starter.query);
      setTerm(starter.term);
    }
    requestAnimationFrame(() => (opensCourseField ? messageField.current : submitButton.current)?.focus());
  };
  const focusCsv = () => {
    if (csvDisclosure.current) csvDisclosure.current.open = true;
    csvField.current?.focus();
  };
  const attachCourses = () => {
    if (!canPlan) return;
    chooseTask("plan");
    requestAnimationFrame(focusCsv);
  };
  const resetConversation = () => {
    invalidate(); setTurns([]); setMessage(""); setGuide(null); setContextTrimmed(false); setAction("chat"); setToolsOpen(false);
    requestAnimationFrame(() => messageField.current?.focus());
  };

  async function send(override?: string) {
    if (!canUseAgent || !connection || loading) return;
    // Choices already carry the next reply. Only a typed first request receives the selected task.
    const rawRequest = (override ?? draftRequest).trim();
    const requestText = action === "chat" ? withWorkspaceTerm(rawRequest, contextTerm, turns.length > 0) : rawRequest;
    invalidate();
    if (action === "chat" && connection.mode !== "model" && !canUseChatTools(requestText)) {
      setError("AI is not configured. Connect a model and try again, or use the manual tools below.");
      return;
    }
    if (action === "plan" && !csv.trim()) { setError("Attach a course CSV to continue."); focusCsv(); return; }
    if (requiresMessage && !requestText) { setError("Describe the course, conflict or room assignment you need."); messageField.current?.focus(); return; }
    if (requestText.length > messageLimit) { setError(`Keep your message to ${messageLimit.toLocaleString()} characters or fewer.`); return; }
    if (usesCsv && new TextEncoder().encode(csv).length > MAX_CSV_BYTES) { setError("The attached CSV must be no larger than 100 KB."); return; }
    const startedAt = revision.current;
    const request = new AbortController(); controller.current = request;
    setLoading(true);
    if (action === "chat") setPendingMessage(requestText);
    const history = turns.flatMap((turn) => [{ role: "user", content: turn.request }, { role: "assistant", content: conversationText(turn.result) }]).slice(-12);
    const body = {
      message: requestText || (action === "conflicts" ? "Review loaded conflicts." : action === "rooms" ? "Show room statistics." : PREVIEW_MESSAGE),
      action,
      ...(action === "plan" ? { policy } : {}),
      ...(action === "chat" ? { history } : {}),
      ...(hasTermFilter && (term || (action === "course-conflict" && contextTerm)) ? { term: term || contextTerm } : {}),
      ...(csv.trim() && usesCsv ? { csv } : {}),
    };
    let trimmed = false;
    // Keep the complete current message and complete recent turns under the API's UTF-8 body limit.
    while (action === "chat" && history.length && new TextEncoder().encode(JSON.stringify(body)).length > 110_000) {
      history.splice(0, 2); trimmed = true;
    }
    if (action === "chat") setContextTrimmed(trimmed);
    try {
      const response = await fetch("/api/planning/assistant", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: request.signal,
        body: JSON.stringify(body),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (request.signal.aborted || startedAt !== revision.current) return;
      if (!response.ok) throw new Error(errorMessage(payload) ?? `Request failed (HTTP ${response.status}). Your input is saved; try again.`);
      if (!isPlanningAssistantResult(payload)) throw new Error("The server returned an incomplete result. Your input is saved; try again.");
      if (action === "chat") {
        const id = ++turnId.current;
        setTurns((current) => [...current, { id, request: requestText, result: payload }].slice(-MAX_CHAT_TURNS));
        setMessage(""); setGuide(null);
      } else setResult(payload);
    } catch (err) {
      if (request.signal.aborted || startedAt !== revision.current) return;
      setError(err instanceof Error ? err.message : "The request did not finish. Your input is saved; try again.");
      if (action === "chat" && override) setMessage(override);
    } finally {
      if (!request.signal.aborted && startedAt === revision.current) { setLoading(false); setPendingMessage(null); controller.current = null; }
    }
  }
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void send(); };
  const confirmedModel = turns.some((turn) => turn.result.mode === "model");
  const modeLabel = !canUseAgent ? "Account access required" : connection ? connection.mode === "model" ? confirmedModel ? "AI responded" : "AI configured" : "Tools mode" : connectionError ? "Unavailable" : "Checking connection";
  const actionLabel = action === "plan" ? "Generate room proposals" : action === "search" ? "Search courses"
    : action === "course-conflict" ? "Find conflicting course" : action === "history" ? "Search teaching history"
      : action === "conflicts" ? "Review conflicts" : action === "rooms" ? "Show room statistics" : "Send";

  return <section aria-labelledby="agent-assistant-heading" className="assistant-panel view-panel min-w-0">
    <header className="assistant-header">
      <div className="assistant-title">{contextTerm && <p className="assistant-term-context">Workspace term · <strong>{termLabel(contextTerm)}</strong></p>}<h1 id="agent-assistant-heading" aria-label="Scheduling assistant">{turns.length || pendingMessage || action !== "chat" ? "Assistant" : "How can I help?"}</h1>{!turns.length && !pendingMessage && action === "chat" && <p className="assistant-intro">{canPlan ? "Find courses, check conflicts, or plan rooms." : "Find courses, rooms and conflicts."}</p>}</div>
      <div className="assistant-toolbar"><span className="assistant-connection-label" data-state={connectionError ? "error" : connection?.mode ?? "pending"}>{modeLabel}</span>{canUseAgent && (turns.length > 0 || pendingMessage) && <button type="button" onClick={resetConversation} disabled={!turns.length && !pendingMessage} className="ui-button ui-button-subtle assistant-new-conversation">New conversation</button>}</div>
    </header>
    {!canUseAgent ? <p className="assistant-access-message">Sign in with an authorized Faculty or scheduling staff account to use the assistant.</p> : <div className="assistant-body">
      {(!connection || connection.mode === "tools") && <div aria-live="polite" className="assistant-status">
        {connectionError ? <div className="notice notice-warning"><p>{connectionError}</p><button type="button" aria-label="Retry connection status" onClick={() => { setConnectionError(null); setConnectionRevision((n) => n + 1); }} className={`mt-2 rounded font-medium underline underline-offset-4 ${focusStyle}`}>Retry connection</button></div>
          : connection ? <><p>AI is not configured. Find an opening or a room by capacity from scheduling snapshots.{canPlan ? " Plan rooms can also draft a room for one course." : ""}</p><button type="button" onClick={() => setConnectionRevision((n) => n + 1)} className={`rounded underline underline-offset-4 ${focusStyle}`}>Check connection</button></>
            : <p>Checking available scheduling services…</p>}
      </div>}
      {action === "chat" && <>
        {contextTrimmed && <p role="status" className="notice notice-warning">Earlier messages were omitted from this request. Please restate any important constraints.</p>}
        <div ref={conversationLog} role="log" aria-label="Agent conversation" aria-live="polite" aria-relevant="additions" tabIndex={turns.length || pendingMessage ? 0 : undefined} className="assistant-conversation">
          {turns.map((turn, index) => <article key={turn.id} aria-label={`Turn ${index + 1}`} className="assistant-turn">
            <div className="assistant-user-message"><span>You</span><p className="whitespace-pre-wrap break-words">{turn.request}</p></div>
            {index === turns.length - 1 ? <AssistantAnswer result={turn.result} canRequestReview={canRequestReview} canOpenBooking={canEdit || canRequestReview}/> : <details className="assistant-previous-answer"><summary className={`break-words ${focusStyle}`}>{turn.result.explanation.slice(0, 160)}{turn.result.explanation.length > 160 ? "…" : ""}</summary><AssistantAnswer result={turn.result} canRequestReview={canRequestReview} canOpenBooking={canEdit || canRequestReview}/></details>}
            {index === turns.length - 1 && turn.result.clarification && (hasStructuredEvidence(turn.result) || turn.result.explanation.trim() !== turn.result.clarification.question.trim() || !!turn.result.clarification.choices?.length) && <div className="assistant-clarification">{(hasStructuredEvidence(turn.result) || turn.result.explanation.trim() !== turn.result.clarification.question.trim()) && <p>{turn.result.clarification.question}</p>}<div className="flex flex-wrap gap-2">{turn.result.clarification.choices?.map((choice) => <button key={choice.value} type="button" disabled={loading || connection?.mode !== "model"} onClick={() => void send(choice.value)} className="ui-button max-w-full whitespace-normal break-words text-left">{choice.label}</button>)}</div></div>}
          </article>)}
          {pendingMessage && <div className="assistant-user-message"><span>You</span><p className="whitespace-pre-wrap break-words">{pendingMessage}</p></div>}
        </div>
      </>}
      {action !== "chat" && !result && <p className="assistant-tool-description">{action === "plan" ? "Import a CSV of new course requests to create a read-only draft. Use chat to find and plan stored courses directly." : action === "search" ? "Search by course code, topic or Class Number. Add a term to narrow the results." : action === "course-conflict" ? "Enter a course and section or Class Number to check why it conflicts and find other rooms at the same time." : action === "history" ? "Search published historical schedules by course, topic or instructor. Pending review sources stay labeled." : action === "conflicts" ? "Compare meeting dates, source records and room occupancy." : "Review recorded room capacities, features and locations."}</p>}
      {action !== "chat" && result && <AssistantAnswer result={result} canRequestReview={canRequestReview} canOpenBooking={canEdit || canRequestReview}/>}
      <form onSubmit={submit} className={`assistant-composer ${action === "chat" ? "is-chat" : "is-tool"}`}>
        <div aria-live="polite" aria-atomic="false">{loading && <p role="status" className="assistant-loading"><span aria-hidden="true"/>Reading course records and checking scheduling tools…</p>}{error && <p id="agent-request-error" role="alert" className="notice notice-error">{error}</p>}</div>
        {action === "chat" && guide && <div className="assistant-task-guide"><p id="agent-task-guide" role="status"><strong>{guide.label}</strong><span>{guide.hint}</span></p><button type="button" aria-label="Use free-form chat" onClick={() => { invalidate(); setGuide(null); messageField.current?.focus(); }} className="ui-button ui-button-subtle">Clear task</button></div>}
        {action === "plan" && <label className="block text-sm font-medium">Allocation policy<select aria-label="Assistant allocation policy" name="allocationPolicy" value={policy} onChange={(event) => { invalidate(); setPolicy(event.target.value as typeof policy); }} className="ui-field mt-2"><option value="balanced">Balanced preferences</option><option value="continuity">Preserve room continuity</option><option value="teaching-continuity">Verified teaching continuity</option><option value="historical-evidence">Historical evidence (pending advisory)</option></select></label>}
        {hasTermFilter && <label className="block text-sm font-medium">{action === "history" ? "Before term (optional)" : "Term (optional)"}<input aria-label="Assistant search term" name="searchTerm" autoComplete="off" value={term} pattern={action === "history" ? "[0-9]{4}(SP|SU|FA)" : "[0-9]{4}(SP|SU|FA|S1|S2)"} placeholder={action === "course-conflict" && contextTerm ? contextTerm : "For example, 2026FA"} onChange={(event) => { invalidate(); setTerm(event.target.value); }} className="ui-field mt-2"/></label>}
        <div className="assistant-composer-row">
          {action !== "rooms" && action !== "conflicts" && <div className="assistant-message-field"><label htmlFor="agent-message" className={`assistant-composer-label ${action === "chat" ? "sr-only" : ""}`}>{action === "chat" && turns.length ? "Continue the conversation" : action === "course-conflict" ? "Course section or Class Number" : "Your request"}</label><textarea ref={messageField} disabled={connecting} aria-label="Your request" id="agent-message" name="request" autoComplete="off" value={message} rows={action === "chat" ? 2 : 3} maxLength={inputLimit} onChange={(event) => updateMessage(event.target.value)} placeholder={action === "chat" ? guide?.placeholder ?? starter?.text ?? (turns.length ? "Ask a follow-up…" : "Ask about courses, rooms or conflicts…") : action === "course-conflict" ? "For example, COMP 301-001" : action === "history" ? "Course code, topic or instructor name" : action === "search" ? "Course code, Class Number or topic" : "Add a note (optional)"} aria-describedby={`agent-input-help${guide ? " agent-task-guide" : ""}${starter ? " agent-starter" : ""}${error ? " agent-request-error" : ""}`} className="ui-field"/></div>}
          <button ref={submitButton} type="submit" aria-label={loading ? "Analyzing…" : actionLabel} disabled={loading || !connection || (action === "chat" && !canChat) || (action === "plan" && !csv.trim()) || (requiresMessage && !message.trim())} className="ui-button ui-button-primary assistant-send">{loading ? "Analyzing…" : action === "chat" ? <>Send<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 13V3m-4 4 4-4 4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg></> : actionLabel}</button>
        </div>
        {starter && <><span id="agent-starter" className="sr-only">{starter.text}</span><button type="button" aria-describedby="agent-starter" onClick={useStarter} className="assistant-use-suggestion">Use suggestion</button></>}
        {guide === toolsPlanPrompt && !message && <button type="button" onClick={() => { updateMessage(toolsPlanPrompt.placeholder); messageField.current?.focus(); }} className="assistant-use-suggestion">Use example</button>}
        {action === "plan" && <details ref={csvDisclosure} className="assistant-csv"><summary className={focusStyle}>Attach course CSV <span>({csv.trim() ? "attached" : "required for batch planning"})</span></summary><div className="assistant-csv-body"><label htmlFor="agent-csv" className="block text-sm font-medium">Course requests CSV</label><p id="agent-csv-help" className="text-xs leading-5 text-[var(--secondary)]">Required: id, title, enrollment, days, start, end, startDate and endDate. Optional term, classNumber, instructorId, preferredBuilding, preferredRoomIds, requiredFeatures and excludedDates use the records under Courses. Separate multiple room IDs, features or excluded dates with |. Maximum 100 KB.</p><textarea ref={csvField} id="agent-csv" name="courseCsv" autoComplete="off" value={csv} onChange={(event) => { invalidate(); setCsv(event.target.value); }} aria-describedby="agent-csv-help" rows={6} spellCheck={false} placeholder="id,title,enrollment,days,start,end,startDate,endDate…" className="ui-field font-mono text-xs"/>{csv && <button type="button" aria-label="Remove attached CSV" onClick={() => { invalidate(); setCsv(""); }} className={`rounded text-xs text-[var(--secondary)] underline underline-offset-4 ${focusStyle}`}>Remove CSV</button>}</div></details>}
        <p id="agent-input-help" className={action === "chat" ? "sr-only" : "assistant-composer-help"}>{action === "chat" ? connection?.mode === "model" ? "Uses stored courses. Keeps the latest 6 turns. Room proposals need review." : "AI is not configured. More tools can still search and plan rooms." : action === "plan" && !csv.trim() ? "Attach a course CSV to continue." : "Read-only results. Editing clears the previous result."}</p>
      </form>
      {action === "chat" && !turns.length && !pendingMessage && <div className="assistant-prompts">{chatPrompts.filter((prompt) => canPlan || prompt.kind !== "plan").map((prompt) => <button key={prompt.label} type="button" aria-label={prompt.label} aria-pressed={guide?.kind === prompt.kind} disabled={connecting} data-kind={prompt.kind} onClick={() => {
        if (connection?.mode === "tools" && prompt.kind === "conflicts") { chooseTask("course-conflict"); messageField.current?.focus(); return; }
        if (connection?.mode === "tools" && prompt.kind === "courses") { chooseTask("search"); return; }
        invalidate(); setGuide(connection?.mode === "tools" && prompt.kind === "plan" ? toolsPlanPrompt : prompt); setMessage(""); messageField.current?.focus();
      }} className="assistant-prompt"><span className="prompt-icon"><PromptIcon kind={prompt.kind}/></span><strong>{prompt.label}</strong></button>)}</div>}
      <details inert={connecting} open={toolsOpen} onToggle={(event) => setToolsOpen(event.currentTarget.open)} className="assistant-tools">
        <summary className={focusStyle}><span>More tools</span></summary>
        <div className="assistant-tools-body"><label className="block text-sm font-medium">Task<select aria-label="Assistant task" name="assistantTask" value={action} onChange={(event) => chooseTask(event.target.value as Task)} className="ui-field mt-2"><option value="chat">Chat</option><option value="search">Search courses</option><option value="history">Search teaching history</option><option value="course-conflict">Find conflicting course</option><option value="conflicts">Review conflict sources</option><option value="rooms">Room statistics</option>{canPlan && <option value="plan">Plan courses from CSV</option>}</select></label>{canPlan && <button type="button" aria-label="Add course requests" onClick={attachCourses} className="ui-button ui-button-subtle">Import new courses from CSV</button>}</div>
        <details className="assistant-connection-details"><summary>Connection &amp; data</summary><p>{connection?.model ?? "No AI model configured"}. Uses imported course records. Current availability and term coverage need verification.</p><p>Keeps the latest 6 turns. New conversation clears this context.</p></details>
      </details>
      {canRequestReview && <SchedulingRequests staff={false}/>}
    </div>}
  </section>;
}
