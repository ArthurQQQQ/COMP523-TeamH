"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PlanningAssistantResult } from "@/lib/planning-agent-types";
import { isPlanningAssistantResult } from "@/lib/planning-response";
import { formatTimeRange } from "@/lib/scheduling";
import { downloadReview } from "@/lib/planning-export";

type Connection = { mode: "tools" | "model"; model: string | null };
const MAX_CSV_BYTES = 100_000;
const MAX_MESSAGE_LENGTH = 4_000;
const PREVIEW_MESSAGE = "Preview room assignments for the attached course CSV.";
const prompts = [
  { label: "Explore rooms", message: "Show the room inventory and recorded capacities." },
  { label: "Plan from CSV", message: PREVIEW_MESSAGE },
];
const focusStyle = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#247da5]";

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
  const csvField = useRef<HTMLTextAreaElement | null>(null);
  const csvDisclosure = useRef<HTMLDetailsElement | null>(null);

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

  const focusCsv = () => {
    if (csvDisclosure.current) csvDisclosure.current.open = true;
    csvField.current?.focus();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit || !connection || loading) return;
    invalidate();
    if (connection.mode === "tools" && !csv.trim()) {
      setError("Attach a course CSV to continue.");
      focusCsv();
      return;
    }
    if (connection.mode === "model" && !message.trim()) {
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
        body: JSON.stringify({ message: message.trim() || PREVIEW_MESSAGE, ...(csv.trim() ? { csv } : {}) }),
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
  const toolsMode = connection?.mode === "tools";
  const modeLabel = !canEdit ? "Admin access" : connection ? (connection.mode === "model" ? "AI configured" : "Tools mode") : connectionError ? "Unavailable" : "Checking status…";

  return (
    <section aria-labelledby="agent-assistant-heading" className="view-panel min-w-0 overflow-hidden">
      <header className="border-b border-[#dfe7eb] px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="text-[#247da5]"><AssistantIcon /></span>
            <h2 id="agent-assistant-heading" className="text-[15px] font-semibold text-[#182c35]">Scheduling assistant</h2>
          </div>
          <span className={`rounded-md px-2 py-1 text-xs font-medium ${connectionError && canEdit ? "bg-amber-50 text-amber-900" : "bg-[#edf6fb] text-[#247da5]"}`}>{modeLabel}</span>
        </div>
      </header>

      {!canEdit ? (
        <div className="px-5 py-6 text-sm leading-6 text-[#617583]">Sign in with an authorized admin account to use the scheduling assistant.</div>
      ) : (
        <div className="space-y-5 p-5">
          <div aria-live="polite" className="text-xs leading-5 text-[#617583]">
            {connectionError ? (
              <div className="notice notice-warning">
                <p>{connectionError}</p>
                <button type="button" onClick={() => { setConnectionError(null); setConnectionRevision((current) => current + 1); }} className={`mt-2 rounded font-medium underline underline-offset-4 ${focusStyle}`}>Retry connection status</button>
              </div>
            ) : connection ? (
              <p>{connection.mode === "tools" ? "AI is not configured. CSV planning uses the loaded schedule." : "Uses stored room data and scheduling tools. Review proposals before booking."}</p>
            ) : <p>Checking available scheduling tools…</p>}
          </div>

          {!result && !loading && (
            <div className="pb-1">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#dbeaf3] bg-[#edf6fb] text-[#247da5] [&_svg]:h-6 [&_svg]:w-6"><AssistantIcon /></div>
              <h3 className="text-base font-semibold text-[#182c35]">{connection?.mode === "model" ? "What would you like to plan?" : "Start with your course list"}</h3>
              <p className="mt-2 text-sm leading-6 text-[#617583]">{connection?.mode === "model" ? "Explore recorded rooms or turn course requests into a draft." : "Bring your course requests. Get room proposals to review."}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {prompts.filter(() => connection?.mode === "model").map((prompt) => (
                  <button key={prompt.label} type="button" onClick={() => {
                    if (toolsMode) focusCsv();
                    else { updateMessage(prompt.message); messageField.current?.focus(); }
                  }} className="ui-button text-xs">{prompt.label}</button>
                ))}
                {connection?.mode !== "model" && <button type="button" onClick={focusCsv} className="ui-button text-xs">Add course requests</button>}
              </div>
            </div>
          )}

          <form onSubmit={(event) => { void submit(event); }} className="space-y-3">
            <div>
              <label htmlFor="agent-message" className="mb-2 block text-sm font-medium text-[#182c35]">Your request</label>
              <textarea ref={messageField} id="agent-message" name="request" autoComplete="off" value={message} rows={3} maxLength={MAX_MESSAGE_LENGTH} onChange={(event) => updateMessage(event.target.value)} placeholder={toolsMode ? "Add a note (optional)…" : "Preview rooms for my semester courses…"} aria-describedby="agent-input-help" className="ui-field w-full min-w-0 resize-y" />
            </div>
            <details ref={csvDisclosure} className="rounded-lg border border-[#dfe7eb]">
              <summary className={`cursor-pointer rounded-lg px-3 py-3 text-xs font-medium text-[#617583] ${focusStyle}`}>Attach course CSV <span className="ml-1 font-normal">({csv.trim() ? "attached" : connection?.mode === "tools" ? "required for planning" : "optional"})</span></summary>
              <div className="space-y-2 border-t border-[#dfe7eb] px-3 py-3">
                <label htmlFor="agent-csv" className="block text-xs font-medium text-[#182c35]">Course requests CSV</label>
                <p id="agent-csv-help" className="break-words text-xs leading-5 text-[#617583]">Include id, title, enrollment, days, start, end, startDate and endDate. Add preferredBuilding when needed. Use excludedDates to skip specific meetings, such as 2027-03-15|2027-03-17. Maximum 100 KB.</p>
                <textarea ref={csvField} id="agent-csv" name="courseCsv" autoComplete="off" value={csv} onChange={(event) => { invalidate(); setCsv(event.target.value); }} aria-describedby="agent-csv-help" rows={6} spellCheck={false} placeholder="id,title,enrollment,days,start,end,startDate,endDate…" className="ui-field w-full min-w-0 resize-y font-mono text-xs" />
                {csv && <button type="button" onClick={() => { invalidate(); setCsv(""); }} className={`rounded text-xs text-[#617583] underline underline-offset-4 ${focusStyle}`}>Remove attached CSV</button>}
              </div>
            </details>
            <button type="submit" disabled={loading || !connection || (toolsMode ? !csv.trim() : !message.trim())} className="ui-button ui-button-primary w-full justify-center">
              {loading ? (toolsMode ? "Generating room proposals…" : "Preparing response…") : (toolsMode ? "Generate room proposals" : "Ask assistant")}
            </button>
            <p id="agent-input-help" className="text-xs leading-5 text-[#617583]">{toolsMode && !csv.trim() ? "Attach a course CSV to continue." : "Read only. Editing your request clears its previous response."}</p>
          </form>

          <div aria-live="polite" aria-atomic="false">
            {loading && <p role="status" className="rounded-lg bg-[#edf6fb] p-3 text-sm leading-6 text-[#247da5]">Checking scheduling tools against the loaded data…</p>}
            {error && <p role="alert" className="notice notice-error">{error}</p>}
            {result && (
              <div className="space-y-4 border-t border-[#dfe7eb] pt-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#182c35]">Assistant response</h3>
                  <span className="rounded-md bg-[#edf6fb] px-2 py-1 text-xs font-medium text-[#247da5]">Review draft</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-[#182c35]">{result.explanation}</p>
                {preview && (
                  <>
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
            )}
          </div>
        </div>
      )}
    </section>
  );
}
