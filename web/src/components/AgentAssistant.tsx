"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PlanningAssistantResult } from "@/lib/planning-agent-types";
import { isPlanningAssistantResult } from "@/lib/planning-response";
import { formatTimeRange } from "@/lib/scheduling";
import { downloadReview } from "@/lib/planning-export";
import { CourseResults, ConflictResults, RoomStats, PlanningInsights } from "./AssistantEvidence";

type Connection = { mode: "tools" | "model"; model: string | null };
type Task = "chat" | "plan" | "search" | "conflicts" | "rooms";
type ChatTurn = { id: number; request: string; result: PlanningAssistantResult };
const MAX_CSV_BYTES = 100_000;
const MAX_MESSAGE_LENGTH = 4_000;
const MAX_CHAT_TURNS = 6;
const PREVIEW_MESSAGE = "Preview room assignments for the attached course CSV.";
const chatPrompts = [
  { label: "查课程", message: "查询 2026 年秋季 COMP 211 的上课时间、教室和来源。" },
  { label: "解释冲突", message: "解释 COMP 110 的 conflict，列出冲突日期和双方来源。" },
  { label: "按偏好分教室", message: "按老师偏好和历史记录给本学期课程分教室；不明确的课程或学期先问我。" },
];
const focusStyle = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#247da5]";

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

function AssistantIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="h-5 w-5"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16m-11 5 2 2 4-4" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}

function conversationText(result: PlanningAssistantResult): string {
  const clarification = result.clarification;
  return [result.explanation, clarification?.question, ...(clarification?.choices?.map((choice) => `${choice.label}：${choice.value}`) ?? [])].filter(Boolean).join("\n").slice(0, MAX_MESSAGE_LENGTH);
}

function AssistantAnswer({ result }: { result: PlanningAssistantResult }) {
  const preview = result.preview;
  const warnings = [...new Set([...result.warnings, ...(preview?.plan.warnings ?? [])])];
  return (
              <div className="space-y-4 border-t border-[#dfe7eb] pt-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#182c35]">Assistant response</h3>
                  <span className="rounded-md bg-[#edf6fb] px-2 py-1 text-xs font-medium text-[#247da5]">Review draft</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-[#182c35]">{result.explanation}</p>
                {result.courses && <CourseResults result={result.courses}/>}
                {result.conflicts && <ConflictResults result={result.conflicts}/>}
                {result.roomStats && <RoomStats result={result.roomStats}/>}
                {result.terms && <section aria-label="Available planning terms" className="space-y-2 text-sm"><h4 className="font-semibold">已导入的学期</h4>{result.terms.terms.length ? <ul className="space-y-2">{result.terms.terms.map((item) => <li key={item.term} className="flex flex-wrap justify-between gap-2 border-b border-[#dfe7eb] pb-2"><span>{item.term}</span><span className="text-[#617583]">{item.count} 门课程</span></li>)}</ul> : <p className="text-[#617583]">尚未导入可用课程。请先由管理员导入获准的数据。</p>}</section>}
                {result.instructors && <section aria-label="Instructor preference evidence" className="space-y-3 text-sm"><h4 className="font-semibold">教师偏好与历史记录</h4>{result.instructors.instructors.length ? result.instructors.instructors.map((instructor) => <article key={instructor.id} className="space-y-2 rounded-lg border border-[#dfe7eb] p-3"><h5 className="font-semibold">{instructor.name}</h5><p className="text-xs leading-5 text-[#617583]">首选教室：{instructor.preferredRoomNames?.join("、") || (instructor.preferredRoomIds.length ? "已记录，请查看来源详情" : "尚未记录")}<br/>偏好楼宇：{instructor.preferredBuilding || "尚未记录"}<br/>所需设备：{instructor.requiredFeatures.join("、") || "尚未记录"}<br/>已记录的偏好未满足：{instructor.historyMisses} 次</p><details className="text-xs leading-5 text-[#617583]"><summary>教师与首选教室记录</summary><p className="mt-2 break-all">教师 ID：{instructor.id}<br/>首选教室 ID：{instructor.preferredRoomIds.join("、") || "尚未记录"}</p></details></article>) : <p className="text-[#617583]">没有找到匹配的教师资料。可使用姓名再次查询，或在 Courses 补充明确的偏好。</p>}</section>}
                {preview && (
                  <>
                    <PlanningInsights preview={preview}/>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => downloadReview(preview, "csv")} className="ui-button text-xs">Download CSV</button>
                      <button type="button" onClick={() => downloadReview(preview, "json")} className="ui-button text-xs">Download JSON</button>
                    </div>
                    <dl className="grid grid-cols-3 divide-x divide-[#dfe7eb] border-y border-[#dfe7eb] py-3 text-center">
                      {[{ label: "Requested", value: preview.plan.summary.requested }, { label: "Proposed", value: preview.plan.summary.proposed }, { label: "Unassigned", value: preview.plan.summary.unassigned }].map((item) => (
                        <div key={item.label} className="min-w-0 px-1"><dt className="text-xs text-[#617583]">{item.label}</dt><dd className="mt-1 text-xl font-semibold tabular-nums text-[#182c35]">{item.value}</dd></div>
                      ))}
                    </dl>
                    <div className="notice notice-warning"><strong>Coverage unknown · Review required</strong><p className="mt-1">No rooms have been reserved. Recheck current availability and full semester coverage before booking.</p></div>
                    {preview.plan.assignments.length > 0 && (
                      <div>
                        <h4 className="text-sm font-medium text-[#182c35]">Proposed rooms</h4>
                        <ul className="mt-2 max-h-96 divide-y divide-[#dfe7eb] overflow-y-auto rounded-lg border border-[#dfe7eb]">
                          {preview.plan.assignments.map((item) => (
                            <li key={item.request.id} className="px-3 py-4">
                              <div className="flex flex-wrap items-start justify-between gap-2"><p className="min-w-0 break-words text-sm font-medium text-[#182c35]">{item.request.title}</p><span className="shrink-0 rounded-md bg-[#edf6fb] px-2 py-1 text-xs font-medium text-[#247da5]">{item.room.name}</span></div>
                              <p className="mt-2 break-words text-xs leading-5 text-[#617583]">{item.request.id} · {item.request.enrollment} students<br />{item.request.days.join("/")} {formatTimeRange(item.request.startMinute, item.request.endMinute)}<br />{item.request.startDate} to {item.request.endDate}</p>
                              <details className="mt-2 text-xs leading-5 text-[#617583]"><summary className={`cursor-pointer rounded ${focusStyle}`}>Why this proposal?</summary><ul className="mt-2 list-disc space-y-1 pl-4">{item.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul></details>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {preview.plan.unassigned.length > 0 && (
                      <div><h4 className="text-sm font-medium text-amber-900">Needs a room ({preview.plan.summary.unassigned})</h4><ul className="mt-3 max-h-64 space-y-4 overflow-y-auto text-xs leading-5">{preview.plan.unassigned.map((item) => <li key={item.request.id} className="border-l-2 border-amber-300 pl-3"><p className="break-words text-sm font-medium text-[#182c35]">{item.request.title} ({item.request.id})</p><ul className="mt-2 list-disc space-y-1 pl-4 text-[#617583]">{item.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul></li>)}</ul></div>
                    )}
                    <details className="text-xs leading-5 text-[#617583]">
                      <summary className={`cursor-pointer rounded ${focusStyle}`}>Data sources and coverage</summary>
                      <p className="mt-2">Google Calendar: {preview.sources.googleCalendarMode}.<br />25Live: {preview.sources.twentyFiveLiveMode === "file" ? "ITS export snapshot" : preview.sources.twentyFiveLiveMode}.<br />Generated: {new Date(preview.generatedAt).toLocaleString()}.</p>
                      <p className="mt-1">Configured modes and recorded syncs do not prove complete coverage.</p>
                      <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">{preview.coverage.map((item, index) => <li key={index} className="break-words">{item.requestId} · {item.roomName} · {item.from} to {item.to}: <strong>unknown</strong>. {item.reason}</li>)}</ul>
                    </details>
                  </>
                )}
                {warnings.length > 0 && <details className="notice notice-warning"><summary className={`cursor-pointer rounded font-medium ${focusStyle}`}>Review notes ({warnings.length})</summary><ul className="mt-2 list-disc space-y-2 pl-4">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
                {result.activity.length > 0 && <details className="text-xs leading-5 text-[#617583]"><summary className={`cursor-pointer rounded ${focusStyle}`}>Tool activity ({result.activity.length})</summary><ul className="mt-2 space-y-1">{result.activity.map((item, index) => <li key={index} className="break-words">{item.tool === "preview_semester_plan" ? "Semester preview" : item.tool === "list_rooms" ? "Room inventory" : item.tool} · {item.status === "complete" ? "Completed" : "Failed"}</li>)}</ul></details>}
              </div>
  );
}

export default function AgentAssistant({ canEdit }: { canEdit: boolean }) {
  const [message, setMessage] = useState("");
  const [csv, setCsv] = useState("");
  const [action, setAction] = useState<Task>("chat");
  const [term, setTerm] = useState("");
  const [policy, setPolicy] = useState<"balanced" | "continuity">("balanced");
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
  const csvField = useRef<HTMLTextAreaElement | null>(null);
  const csvDisclosure = useRef<HTMLDetailsElement | null>(null);
  const usesCsv = action === "plan";
  const requiresMessage = action === "search" || action === "chat";
  const messageLimit = action === "search" ? 200 : MAX_MESSAGE_LENGTH;

  useEffect(() => {
    if (!canEdit) return;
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
  }, [canEdit, connectionRevision]);

  useEffect(() => () => { revision.current += 1; controller.current?.abort(); }, [canEdit]);

  const invalidate = () => {
    revision.current += 1;
    controller.current?.abort(); controller.current = null;
    setResult(null); setError(null); setLoading(false); setPendingMessage(null);
  };
  const updateMessage = (next: string) => { invalidate(); setMessage(next); };
  const chooseTask = (next: Task) => { invalidate(); setAction(next); };
  const focusCsv = () => {
    if (csvDisclosure.current) csvDisclosure.current.open = true;
    csvField.current?.focus();
  };
  const attachCourses = () => {
    chooseTask("plan");
    requestAnimationFrame(focusCsv);
  };
  const resetConversation = () => {
    invalidate(); setTurns([]); setMessage(""); setContextTrimmed(false); setAction("chat");
    requestAnimationFrame(() => messageField.current?.focus());
  };

  async function send(override?: string) {
    if (!canEdit || !connection || loading) return;
    const requestText = (override ?? message).trim();
    invalidate();
    if (action === "chat" && connection.mode !== "model") {
      setError("AI 尚未连接。请配置模型后重试；你也可以先使用下方的数据查询和排课工具。");
      return;
    }
    if (action === "plan" && !csv.trim()) { setError("Attach a course CSV to continue."); focusCsv(); return; }
    if (requiresMessage && !requestText) { setError("请描述要查询的课程、冲突或排课需求。"); messageField.current?.focus(); return; }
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
      ...(action === "search" && term ? { term } : {}),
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
      if (!response.ok) throw new Error(errorMessage(payload) ?? `请求未完成（HTTP ${response.status}）。输入已保留，可以重试。`);
      if (!isPlanningAssistantResult(payload)) throw new Error("服务器返回的结果不完整。输入已保留，请重试。");
      if (action === "chat") {
        const id = ++turnId.current;
        setTurns((current) => [...current, { id, request: requestText, result: payload }].slice(-MAX_CHAT_TURNS));
        setMessage("");
      } else setResult(payload);
    } catch (err) {
      if (request.signal.aborted || startedAt !== revision.current) return;
      setError(err instanceof Error ? err.message : "请求未完成。输入已保留，请重试。");
      if (action === "chat" && override) setMessage(override);
    } finally {
      if (!request.signal.aborted && startedAt === revision.current) { setLoading(false); setPendingMessage(null); controller.current = null; }
    }
  }
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void send(); };
  const confirmedModel = turns.some((turn) => turn.result.mode === "model");
  const modeLabel = !canEdit ? "Admin access" : connection ? connection.mode === "model" ? confirmedModel ? "AI 已响应" : "AI configured" : "Tools mode" : connectionError ? "Unavailable" : "Checking status…";

  return <section aria-labelledby="agent-assistant-heading" className="view-panel min-w-0 overflow-hidden">
    <header className="border-b border-[#dfe7eb] px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5"><span className="text-[#247da5]"><AssistantIcon/></span><h2 id="agent-assistant-heading" className="text-[15px] font-semibold text-[#182c35]">Scheduling assistant</h2></div>
        <span className="rounded-md bg-[#edf6fb] px-2 py-1 text-xs font-medium text-[#247da5]">{modeLabel}</span>
      </div>
    </header>
    {!canEdit ? <p className="px-5 py-6 text-sm leading-6 text-[#617583]">请使用获授权的管理员账户登录后使用排课助手。</p> : <div className="space-y-5 p-5">
      <div aria-live="polite" className="text-xs leading-5 text-[#617583]">
        {connectionError ? <div className="notice notice-warning"><p>{connectionError}</p><button type="button" onClick={() => { setConnectionError(null); setConnectionRevision((n) => n + 1); }} className={`mt-2 rounded font-medium underline underline-offset-4 ${focusStyle}`}>Retry connection status</button></div>
          : connection ? <><p>{connection.mode === "tools" ? "AI is not configured. 中文对话需要连接模型；数据查询与 CSV 工具仍可使用。" : confirmedModel ? "已收到模型回复。课程、冲突和分房结果来自当前已导入的数据。" : "模型已配置。直接用中文描述需求，首次回复后可确认实际调用结果。"}</p>{connection.model && <p className="mt-1 break-all">{connection.model}</p>}{connection.mode === "tools" && <button type="button" onClick={() => setConnectionRevision((n) => n + 1)} className={`mt-2 rounded font-medium underline underline-offset-4 ${focusStyle}`}>重新检查 AI 连接</button>}</>
            : <p>正在检查可用的排课服务…</p>}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#dfe7eb] pb-4">
        <label className="min-w-0 flex-1 text-xs font-medium text-[#617583]">使用方式<select aria-label="Assistant task" name="assistantTask" value={action} onChange={(event) => chooseTask(event.target.value as Task)} className="ui-field mt-1 w-full"><option value="chat">中文对话</option><option value="search">Search courses · 数据查询</option><option value="conflicts">Review conflicts · 冲突来源</option><option value="rooms">Room statistics · 房间统计</option><option value="plan">Plan courses · CSV 批量排课</option></select></label>
        <button type="button" onClick={resetConversation} disabled={!turns.length && !pendingMessage} className="ui-button ui-button-subtle text-xs">新对话</button>
      </div>

      {action === "chat" && <>
        {contextTrimmed && <p role="status" className="notice notice-warning">较早的内容已从本次请求中省略；重要条件请再次说明。</p>}
        {!turns.length && !pendingMessage && <div className="space-y-3 pb-1"><h3 className="text-base font-semibold text-[#182c35]">用中文开始排课工作</h3><p className="text-sm leading-6 text-[#617583]">查询课程、解释 conflict，或按老师偏好和历史记录生成分房草案。已有课程从数据库读取，无需填写 CSV。</p><div className="flex flex-wrap gap-2">{chatPrompts.map((prompt) => <button key={prompt.label} type="button" onClick={() => { updateMessage(prompt.message); messageField.current?.focus(); }} className="ui-button text-xs">{prompt.label}</button>)}</div></div>}
        <div role="log" aria-label="Agent conversation" aria-live="polite" aria-relevant="additions" className="space-y-5">
          {turns.map((turn, index) => <article key={turn.id} aria-label={`对话 ${index + 1}`} className="min-w-0 space-y-3">
            <div className="ml-6 rounded-lg bg-[#edf6fb] px-4 py-3"><p className="mb-1 text-xs font-medium text-[#247da5]">你</p><p className="whitespace-pre-wrap break-words text-sm leading-6 text-[#182c35]">{turn.request}</p></div>
            {index === turns.length - 1 ? <AssistantAnswer result={turn.result}/> : <details className="border-b border-[#dfe7eb] pb-3 text-sm"><summary className="cursor-pointer break-words text-[#617583]">{turn.result.explanation.slice(0, 160)}{turn.result.explanation.length > 160 ? "…" : ""}</summary><AssistantAnswer result={turn.result}/></details>}
            {index === turns.length - 1 && turn.result.clarification && <div className="space-y-2 rounded-lg border border-[#c7dfe9] bg-[#f5fbfe] p-3"><p className="text-sm leading-6">{turn.result.clarification.question}</p><div className="flex flex-wrap gap-2">{turn.result.clarification.choices?.map((choice) => <button key={choice.value} type="button" disabled={loading || connection?.mode !== "model"} onClick={() => void send(choice.value)} className="ui-button max-w-full whitespace-normal break-words text-left text-xs">{choice.label}</button>)}</div></div>}
          </article>)}
          {pendingMessage && <div className="ml-6 rounded-lg bg-[#edf6fb] px-4 py-3"><p className="mb-1 text-xs font-medium text-[#247da5]">你</p><p className="whitespace-pre-wrap break-words text-sm leading-6">{pendingMessage}</p></div>}
        </div>
      </>}

      {action !== "chat" && !result && <p className="text-sm leading-6 text-[#617583]">{action === "plan" ? "将新课程请求导入为 CSV，生成只读草案。已有课程也可以在中文对话中直接查询并安排。" : action === "search" ? "按课程代码、主题或 Class Number 查询；可以限定学期。" : action === "conflicts" ? "比较实际日期、来源记录及房间占用。" : "查看已记录的房间容量、设备和位置。"}</p>}

      <form onSubmit={submit} className="space-y-3">
        {action === "plan" && <label className="block text-sm font-medium">Allocation policy<select aria-label="Assistant allocation policy" name="allocationPolicy" value={policy} onChange={(event) => { invalidate(); setPolicy(event.target.value as typeof policy); }} className="ui-field mt-2 w-full"><option value="balanced">Balanced preferences</option><option value="continuity">Preserve room continuity</option></select></label>}
        {action === "search" && <label className="block text-sm font-medium">Term (optional)<input aria-label="Assistant search term" name="searchTerm" autoComplete="off" value={term} pattern="[0-9]{4}(SP|SU|FA)" placeholder="2026FA…" onChange={(event) => { invalidate(); setTerm(event.target.value); }} className="ui-field mt-2 w-full"/></label>}
        {action !== "rooms" && action !== "conflicts" && <div><label htmlFor="agent-message" className="mb-2 block text-sm font-medium text-[#182c35]">{action === "chat" ? turns.length ? "继续对话" : "描述你的任务" : "Your request"}</label><textarea ref={messageField} aria-label="Your request" id="agent-message" name="request" autoComplete="off" value={message} rows={3} maxLength={messageLimit} onChange={(event) => updateMessage(event.target.value)} placeholder={action === "chat" ? "例如：查一下 COMP 211；给这些课程按老师偏好重新分房…" : action === "search" ? "Class Number, course code or topic…" : "Add a note (optional)…"} aria-describedby="agent-input-help" className="ui-field w-full min-w-0 resize-y"/></div>}
        {action === "plan" && <details ref={csvDisclosure} className="rounded-lg border border-[#dfe7eb]"><summary className={`cursor-pointer rounded-lg px-3 py-3 text-xs font-medium text-[#617583] ${focusStyle}`}>Attach course CSV <span className="ml-1 font-normal">({csv.trim() ? "attached" : "required for planning"})</span></summary><div className="space-y-2 border-t border-[#dfe7eb] px-3 py-3"><label htmlFor="agent-csv" className="block text-xs font-medium text-[#182c35]">Course requests CSV</label><p id="agent-csv-help" className="break-words text-xs leading-5 text-[#617583]">Include id, title, enrollment, days, start, end, startDate and endDate. Optional term, classNumber, instructorId, preferredBuilding, preferredRoomIds, requiredFeatures and excludedDates use the records maintained under Courses. Separate room IDs, features and excluded dates with |. Maximum 100 KB.</p><textarea ref={csvField} id="agent-csv" name="courseCsv" autoComplete="off" value={csv} onChange={(event) => { invalidate(); setCsv(event.target.value); }} aria-describedby="agent-csv-help" rows={6} spellCheck={false} placeholder="id,title,enrollment,days,start,end,startDate,endDate…" className="ui-field w-full min-w-0 resize-y font-mono text-xs"/>{csv && <button type="button" onClick={() => { invalidate(); setCsv(""); }} className={`rounded text-xs text-[#617583] underline underline-offset-4 ${focusStyle}`}>Remove attached CSV</button>}</div></details>}
        <button type="submit" disabled={loading || !connection || (action === "chat" && connection.mode !== "model") || (action === "plan" && !csv.trim()) || (requiresMessage && !message.trim())} className="ui-button ui-button-primary w-full justify-center">{loading ? "正在查询和分析…" : action === "chat" ? "发送" : action === "plan" ? "Generate room proposals" : action === "search" ? "Search courses" : action === "conflicts" ? "Review conflicts" : "Show room statistics"}</button>
        <p id="agent-input-help" className="text-xs leading-5 text-[#617583]">{action === "chat" ? connection?.mode === "model" ? "会保留最近 6 轮对话；需要明确课程或学期时，助手会继续询问。所有分房结果均为待审核草案。" : "AI 尚未连接。配置模型后可直接中文对话；下方工具可独立使用。" : action === "plan" && !csv.trim() ? "Attach a course CSV to continue." : "Read only. Editing your request clears its previous response."}</p>
      </form>
      <div aria-live="polite" aria-atomic="false">{loading && <p role="status" className="rounded-lg bg-[#edf6fb] p-3 text-sm leading-6 text-[#247da5]">正在读取课程资料并检查排课工具…</p>}{error && <p role="alert" className="notice notice-error">{error}</p>}{action !== "chat" && result && <AssistantAnswer result={result}/>}</div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#dfe7eb] pt-3"><p className="text-xs text-[#617583]">新课程也可批量导入。</p><button type="button" aria-label="Add course requests" onClick={attachCourses} className="ui-button ui-button-subtle text-xs">导入课程 CSV</button></div>
    </div>}
  </section>;
}
