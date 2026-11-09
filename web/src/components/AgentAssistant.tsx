"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PlanningAssistantResult } from "@/lib/planning-agent-types";
import { isPlanningAssistantResult } from "@/lib/planning-response";
import { formatTimeRange } from "@/lib/scheduling";
import { downloadReview } from "@/lib/planning-export";

type Connection = { mode: "tools" | "model"; model: string | null };
const MAX_CSV_BYTES = 100_000;
const MAX_MESSAGE_LENGTH = 4_000;
const prompts = [
  { label: "Explore rooms", message: "Show the room inventory and recorded capacities." },
  { label: "Plan from CSV", message: "Preview room assignments for the attached course CSV." },
];
const fieldStyle = "w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#4b9cd3] focus:outline-none focus:ring-2 focus:ring-[#4b9cd3]/25 disabled:cursor-not-allowed disabled:bg-slate-50";
const focusStyle = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#27668d]";

function errorMessage(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const payload = value as { error?: unknown; message?: unknown };
  if (typeof payload.error === "string") return payload.error;
  if (payload.error && typeof payload.error === "object" && "message" in payload.error && typeof payload.error.message === "string") {
    return payload.error.message;
  }
  return typeof payload.message === "string" ? payload.message : null;
}

function isConnection(value: unknown): value is Connection {
  if (!value || typeof value !== "object") return false;
  const config = value as Partial<Connection>;
  return (config.mode === "tools" || config.mode === "model") && (config.model === null || typeof config.model === "string");
}

function AssistantIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="h-5 w-5">
      <rect x="4" y="5" width="16" height="15" rx="3" />
      <path d="M8 3v4M16 3v4M4 10h16m-11 5 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function AgentAssistant({ canEdit }: { canEdit: boolean }) {
  const [message, setMessage] = useState("");
  const [csv, setCsv] = useState("");
  const [connection, setConnection] = useState<Connection | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectionRevision, setConnectionRevision] = useState(0);
  const [result, setResult] = useState<PlanningAssistantResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const messageField = useRef<HTMLTextAreaElement | null>(null);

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
        setConnection(payload);
        setConnectionError(null);
      } catch (err) {
        if (request.signal.aborted) return;
        setConnection(null);
        setConnectionError(err instanceof Error ? err.message : "Assistant status is unavailable. Try again.");
      }
    };
    void load();
    return () => request.abort();
  }, [canEdit, connectionRevision]);

  useEffect(() => () => {
    revision.current += 1;
    controller.current?.abort();
  }, [canEdit]);

  const invalidate = () => {
    revision.current += 1;
    controller.current?.abort();
    controller.current = null;
    setResult(null);
    setError(null);
    setLoading(false);
  };

  const updateMessage = (next: string) => {
    invalidate();
    setMessage(next);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit || !connection || loading) return;
    invalidate();
    if (!message.trim()) {
      setError("Enter a scheduling question or choose a prompt.");
      return;
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      setError("Keep your message to 4,000 characters or fewer.");
      return;
    }
    if (new TextEncoder().encode(csv).length > MAX_CSV_BYTES) {
      setError("The attached CSV must be no larger than 100 KB.");
      return;
    }
    const startedAt = revision.current;
    const request = new AbortController();
    controller.current = request;
    setLoading(true);
    try {
      const response = await fetch("/api/planning/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: message.trim(), ...(csv.trim() ? { csv } : {}) }),
        signal: request.signal,
      });
      const payload: unknown = await response.json().catch(() => null);
      if (request.signal.aborted || startedAt !== revision.current) return;
      if (!response.ok) throw new Error(errorMessage(payload) ?? `The assistant request failed (HTTP ${response.status}). Your input is still here.`);
      if (!isPlanningAssistantResult(payload)) throw new Error("The server returned an incomplete response. Your input is still here; try again.");
      setResult(payload);
    } catch (err) {
      if (request.signal.aborted || startedAt !== revision.current) return;
      setError(err instanceof Error ? err.message : "The assistant could not respond. Your input is still here; try again.");
    } finally {
      if (!request.signal.aborted && startedAt === revision.current) {
        setLoading(false);
        controller.current = null;
      }
    }
  };

  const preview = result?.preview;
  const warnings = result ? [...new Set([...result.warnings, ...(preview?.plan.warnings ?? [])])] : [];
  const modeLabel = !canEdit ? "Admin access" : connection ? (connection.mode === "model" ? "AI configured" : "Tools mode") : connectionError ? "Unavailable" : "Checking status…";

  return (
    <section aria-labelledby="agent-assistant-heading" className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="border-b border-slate-100 px-5 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eaf3fa] text-[#27668d]"><AssistantIcon /></span>
            <h2 id="agent-assistant-heading" className="text-base font-semibold tracking-tight text-[#132d45]">Scheduling assistant</h2>
          </div>
          <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${connectionError && canEdit ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-600"}`}>{modeLabel}</span>
        </div>
        <p className="mt-3 text-sm leading-6 text-slate-500">Room questions, semester proposals, and a clear next step.</p>
      </header>

      {!canEdit ? (
        <div className="px-5 py-6 text-sm leading-6 text-slate-600">Sign in with an authorized admin account to use the scheduling assistant.</div>
      ) : (
        <div className="space-y-5 p-5">
          <div aria-live="polite" className="text-xs leading-5 text-slate-500">
            {connectionError ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <p>{connectionError}</p>
                <button type="button" onClick={() => { setConnectionError(null); setConnectionRevision((current) => current + 1); }} className={`mt-2 rounded font-semibold underline underline-offset-4 ${focusStyle}`}>Retry connection status</button>
              </div>
            ) : connection ? (
              <p>{connection.mode === "tools" ? "AI is not configured. Attach a course CSV to use the planning tool." : "AI explanations use scheduling tools. Review every proposal before booking."}</p>
            ) : <p>Checking available scheduling tools…</p>}
          </div>

          {!result && !loading && (
            <div>
              <p className="text-sm font-medium text-[#132d45]">What are you planning?</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">{connection?.mode === "model" ? "Explore the room inventory or attach course requests to prepare a draft." : "Attach course requests to prepare a draft against the loaded schedule."}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {prompts.filter((prompt) => connection?.mode === "model" || prompt.label === "Plan from CSV").map((prompt) => (
                  <button key={prompt.label} type="button" onClick={() => { updateMessage(prompt.message); messageField.current?.focus(); }} className={`rounded-lg border border-[#cbdfea] bg-[#f3f8fc] px-3 py-2 text-xs font-medium text-[#27668d] transition hover:bg-[#eaf3fa] ${focusStyle}`}>{prompt.label}<span aria-hidden="true" className="ml-2">↗</span></button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={(event) => { void submit(event); }} className="space-y-3">
            <div>
              <label htmlFor="agent-message" className="mb-2 block text-xs font-semibold text-slate-700">Your request</label>
              <textarea ref={messageField} id="agent-message" value={message} rows={4} maxLength={MAX_MESSAGE_LENGTH} onChange={(event) => updateMessage(event.target.value)} placeholder="Find room proposals for my semester courses…" aria-describedby="agent-input-help" className={fieldStyle} />
            </div>
            <details className="group rounded-xl border border-slate-200">
              <summary className={`cursor-pointer rounded-xl px-3 py-3 text-xs font-medium text-slate-600 ${focusStyle}`}>Attach course CSV <span className="ml-1 text-slate-400">{csv.trim() ? "· attached" : "· optional"}</span></summary>
              <div className="space-y-2 px-3 pb-3">
                <label htmlFor="agent-csv" className="block text-xs font-semibold text-slate-700">Course requests CSV</label>
                <p id="agent-csv-help" className="text-[11px] leading-5 text-slate-500">Paste the header and course rows. Use id, title, enrollment, days, start, end, startDate, endDate, and optional preferredBuilding. Maximum 100 KB.</p>
                <textarea id="agent-csv" value={csv} onChange={(event) => { invalidate(); setCsv(event.target.value); }} aria-describedby="agent-csv-help" rows={6} spellCheck={false} placeholder="id,title,enrollment,days,start,end,startDate,endDate" className={`${fieldStyle} font-mono text-xs`} />
                {csv && <button type="button" onClick={() => { invalidate(); setCsv(""); }} className={`rounded text-xs text-slate-600 underline underline-offset-4 ${focusStyle}`}>Remove attached CSV</button>}
              </div>
            </details>
            <button type="submit" disabled={loading || !connection || !message.trim()} className={`flex w-full items-center justify-center gap-2 rounded-xl bg-[#27668d] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#1c506f] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 ${focusStyle}`}>
              {loading ? "Preparing response…" : "Ask assistant"}<span aria-hidden="true">{loading ? "…" : "→"}</span>
            </button>
            <p id="agent-input-help" className="text-[11px] leading-5 text-slate-500">Read only. Proposals stay drafts; review and recheck before booking. Editing input clears the previous response.</p>
          </form>

          <div aria-live="polite" aria-atomic="false">
            {loading && <p role="status" className="rounded-xl bg-[#f3f8fc] p-3 text-xs leading-5 text-[#27668d]">Checking scheduling tools against the loaded data…</p>}
            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm leading-6 text-red-800">{error}</p>}
            {result && (
              <div className="space-y-4 border-t border-slate-100 pt-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#132d45]">Assistant response</h3>
                  <span className="rounded-md bg-amber-50 px-2 py-1 text-[10px] font-bold tracking-wider text-amber-900">DRAFT</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{result.explanation}</p>
                {preview && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => downloadReview(preview, "csv")} className={`rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${focusStyle}`}>Download CSV</button>
                      <button type="button" onClick={() => downloadReview(preview, "json")} className={`rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${focusStyle}`}>Download JSON</button>
                    </div>
                    <dl className="grid grid-cols-3 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-slate-50 py-3 text-center">
                      {[{ label: "Requested", value: preview.plan.summary.requested }, { label: "Proposed", value: preview.plan.summary.proposed }, { label: "Unassigned", value: preview.plan.summary.unassigned }].map((item) => (
                        <div key={item.label} className="min-w-0 px-1"><dt className="text-[10px] text-slate-500">{item.label}</dt><dd className="mt-1 text-xl font-semibold text-[#132d45]">{item.value}</dd></div>
                      ))}
                    </dl>
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950"><strong>Coverage unknown · Review required</strong><p className="mt-1">These room proposals use the loaded schedule. No rooms have been reserved; current availability and full semester coverage need rechecking.</p></div>
                    {preview.plan.assignments.length > 0 && (
                      <div>
                        <h4 className="text-xs font-semibold text-slate-700">Proposed rooms</h4>
                        <ul className="mt-2 max-h-80 space-y-2 overflow-y-auto pr-1">
                          {preview.plan.assignments.map((item) => (
                            <li key={item.request.id} className="rounded-xl border border-slate-200 px-3 py-3">
                              <div className="flex flex-wrap items-start justify-between gap-2"><p className="min-w-0 break-words text-xs font-semibold text-slate-800">{item.request.title}</p><span className="shrink-0 rounded-md bg-[#eaf3fa] px-2 py-1 text-[11px] font-semibold text-[#27668d]">{item.room.name}</span></div>
                              <p className="mt-1 break-words text-[11px] leading-5 text-slate-500">{item.request.id} · {item.request.enrollment} students<br />{item.request.days.join("/")} · {formatTimeRange(item.request.startMinute, item.request.endMinute)}</p>
                              <details className="mt-2 text-[11px] leading-5 text-slate-500"><summary className={`cursor-pointer rounded text-slate-600 ${focusStyle}`}>Why this proposal?</summary><ul className="mt-1 list-disc space-y-1 pl-4">{item.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul></details>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {preview.plan.unassigned.length > 0 && (
                      <div><h4 className="text-xs font-semibold text-amber-900">Needs a room · {preview.plan.summary.unassigned} unassigned</h4><ul className="mt-2 max-h-64 space-y-3 overflow-y-auto text-xs leading-5">{preview.plan.unassigned.map((item) => <li key={item.request.id} className="border-l-2 border-amber-300 pl-3"><p className="break-words font-medium text-slate-800">{item.request.title} ({item.request.id})</p><ul className="mt-1 list-disc space-y-1 pl-4 text-slate-600">{item.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul></li>)}</ul></div>
                    )}
                    <details className="text-[11px] leading-5 text-slate-500">
                      <summary className={`cursor-pointer rounded ${focusStyle}`}>Data sources and coverage</summary>
                      <p className="mt-2">Google Calendar: {preview.sources.googleCalendarMode}.<br />25Live: {preview.sources.twentyFiveLiveMode === "file" ? "ITS export snapshot" : preview.sources.twentyFiveLiveMode}.<br />Generated: {new Date(preview.generatedAt).toLocaleString()}.</p>
                      <p className="mt-1">Configured modes and recorded syncs do not prove complete coverage.</p>
                      <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">{preview.coverage.map((item, index) => <li key={index} className="break-words">{item.requestId} · {item.roomName} · {item.from} to {item.to}: <strong>unknown</strong>. {item.reason}</li>)}</ul>
                    </details>
                  </>
                )}
                {warnings.length > 0 && <details className="rounded-xl bg-amber-50 px-3 py-3 text-xs leading-5 text-amber-950"><summary className={`cursor-pointer rounded font-medium ${focusStyle}`}>Review notes ({warnings.length})</summary><ul className="mt-2 list-disc space-y-2 pl-4">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
                {result.activity.length > 0 && <details className="text-[11px] leading-5 text-slate-500"><summary className={`cursor-pointer rounded ${focusStyle}`}>Tool activity ({result.activity.length})</summary><ul className="mt-2 space-y-1">{result.activity.map((item, index) => <li key={index} className="break-words">{item.tool === "preview_semester_plan" ? "Semester preview" : item.tool === "list_rooms" ? "Room inventory" : item.tool} · {item.status === "complete" ? "Completed" : "Failed"}</li>)}</ul></details>}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
