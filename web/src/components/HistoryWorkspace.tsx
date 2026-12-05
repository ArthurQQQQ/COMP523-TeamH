"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { isSingleHistoricalInstructorName, type HistoricalEvidenceRecord, type HistoricalEvidenceResult } from "@/lib/historical-evidence";
import type { HistoricalPreviewInput } from "@/lib/historical-preview";
import { isHistoricalEvidenceResult, isSemesterPreview } from "@/lib/planning-response";
import type { Weekday } from "@/lib/scheduling";
import type { SemesterPreview } from "@/services/semester-planning";
import type { HistoricalReviewInput } from "@/services/historical-review";
import { HistoricalEvidenceCard } from "./AssistantEvidence";
import { AssistantAnswer } from "./AgentAssistant";

const weekdays: { value: Weekday; label: string }[] = [{ value: "MON", label: "Mon" }, { value: "TUE", label: "Tue" }, { value: "WED", label: "Wed" }, { value: "THU", label: "Thu" }, { value: "FRI", label: "Fri" }, { value: "SAT", label: "Sat" }, { value: "SUN", label: "Sun" }];
const focusStyle = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]";
const labelStyle = "block min-w-0 text-sm font-medium";
const fieldStyle = "ui-field mt-2";
function errorMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const value = payload as { error?: unknown; message?: unknown };
  if (typeof value.error === "string") return value.error;
  if (value.error && typeof value.error === "object" && "message" in value.error && typeof value.error.message === "string") return value.error.message;
  return typeof value.message === "string" ? value.message : null;
}
function minutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function HistoricalReviewForm({ record, onSaved, onReload, onClose, onBusy }: {
  record: HistoricalEvidenceRecord;
  onSaved: () => Promise<void>;
  onReload: () => Promise<void>;
  onClose: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const [decision, setDecision] = useState(record.reviewStatus);
  const [note, setNote] = useState(record.reviewNote ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => { heading.current?.focus(); return () => request.current?.abort(); }, []);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || needsReload) return;
    if (decision !== "PENDING" && !note.trim()) { setError("Add the source evidence or reason for this decision."); return; }
    const controller = new AbortController(); request.current = controller;
    setSaving(true); onBusy(true); setError(null);
    const body: HistoricalReviewInput = { id: record.id, reviewStatus: decision, reviewNote: note.trim(), expectedStatus: record.reviewStatus, expectedReviewedAt: record.reviewedAt ?? null };
    try {
      const response = await fetch("/api/planning/historical-evidence", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller.signal, cache: "no-store" });
      const payload: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (response.status !== 400) setNeedsReload(true);
        throw new Error(errorMessage(payload) ?? `The review could not be saved (HTTP ${response.status}). Reload history before trying again.`);
      }
      if (!payload || typeof payload !== "object" || !("id" in payload) || payload.id !== record.id || !("reviewStatus" in payload) || payload.reviewStatus !== decision) {
        setNeedsReload(true); throw new Error("The save could not be verified. Reload history before trying again.");
      }
      await onSaved();
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (!(cause instanceof Error)) setNeedsReload(true);
        setError(cause instanceof Error ? cause.message : "The save could not be verified. Reload history before trying again.");
        // A network failure may occur after the server committed; never retry silently.
        if (cause instanceof TypeError) setNeedsReload(true);
      }
    } finally { if (!controller.signal.aborted) setSaving(false); onBusy(false); }
  };
  return <section aria-label="Review historical source" className="mt-4 space-y-4 border-t border-[var(--rule)] pt-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h5 ref={heading} tabIndex={-1} className="text-sm font-semibold focus:outline-none">Review source</h5><button type="button" disabled={saving} onClick={onClose} className="ui-button ui-button-subtle">Close review</button></div>
    <p className="text-xs leading-5 text-[var(--secondary)]">Review the linked source row before deciding. Confirmation records an observation, not seniority or a teacher preference. {record.evidenceKind === "historical_planning_draft" ? "This planning draft remains reference-only after confirmation." : "Rejected sources are excluded from Agent history and room proposals."}</p>
    {record.reviewedAt ? <p className="text-xs leading-5 text-[var(--secondary)]">Last reviewed by {record.reviewedBy ?? "an authorized reviewer"} · {new Date(record.reviewedAt).toLocaleString()}</p> : null}
    <form onSubmit={(event) => void submit(event)} className="space-y-3">
      <label className={labelStyle}>Review decision<select value={decision} disabled={saving || needsReload} onChange={(event) => { setDecision(event.target.value as HistoricalReviewInput["reviewStatus"]); setError(null); }} className={fieldStyle}><option value="PENDING">Return to pending</option><option value="CONFIRMED">Confirm source</option><option value="REJECTED">Reject source</option></select></label>
      <label className={labelStyle}>Review note<textarea value={note} rows={3} maxLength={2_000} required={decision !== "PENDING"} disabled={saving || needsReload} placeholder="What did you verify, or why should this source be rejected?" onChange={(event) => { setNote(event.target.value); setError(null); }} className={fieldStyle}/></label>
      {error ? <p role="alert" className="notice notice-error">{error}</p> : null}
      <div className="flex flex-wrap gap-3"><button type="submit" disabled={saving || needsReload} className="ui-button ui-button-primary">{saving ? "Saving review…" : "Save review"}</button>{needsReload ? <button type="button" disabled={saving} onClick={() => void onReload()} className="ui-button ui-button-subtle">Reload history</button> : null}</div>
    </form>
  </section>;
}

function HistoricalPreviewForm({ record, onClose }: { record: HistoricalEvidenceRecord; onClose: () => void }) {
  const codes = [...new Set([record.courseCode, ...record.courseAliases].filter((code): code is string => Boolean(code && /^[A-Z]{2,8}\s*\d{1,4}[A-Z]?$/iu.test(code))))];
  const [courseCode, setCourseCode] = useState(codes.length === 1 ? codes[0] : "");
  const [targetTerm, setTargetTerm] = useState("");
  const [enrollment, setEnrollment] = useState("");
  const [days, setDays] = useState<Weekday[]>([]);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [usePendingHistory, setUsePendingHistory] = useState(false);
  const [preview, setPreview] = useState<SemesterPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => () => { revision.current += 1; request.current?.abort(); }, []);
  const invalidate = () => { revision.current++; request.current?.abort(); request.current = null; setPreview(null); setError(null); setLoading(false); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); invalidate();
    if (!days.length) { setError("Choose at least one meeting day."); return; }
    if (!courseCode || !targetTerm || !enrollment || !start || !end || !startDate || !endDate) { setError("Complete the target term, course code, enrollment, days, times and dates."); return; }
    if (minutes(start) >= minutes(end) || startDate > endDate) { setError("End time must follow start time, and the end date cannot precede the start date."); return; }
    const body: HistoricalPreviewInput = { recordId: record.id, targetTerm, courseCode, enrollment: Number(enrollment), days, startMinute: minutes(start), endMinute: minutes(end), startDate, endDate, usePendingHistory };
    const startedAt = revision.current;
    const controller = new AbortController(); request.current = controller; setLoading(true);
    try {
      const response = await fetch("/api/planning/historical-preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller.signal, cache: "no-store" });
      const payload: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted || startedAt !== revision.current) return;
      if (!response.ok) throw new Error(errorMessage(payload) ?? `Preview failed (HTTP ${response.status}). Your input is saved.`);
      if (!isSemesterPreview(payload)) throw new Error("The server returned an incomplete preview. Your input is saved.");
      setPreview(payload);
    } catch (err) { if (!controller.signal.aborted && startedAt === revision.current) setError(err instanceof Error ? err.message : "The preview did not finish. Try again."); }
    finally { if (!controller.signal.aborted && startedAt === revision.current) { setLoading(false); request.current = null; } }
  };
  return <section aria-label="New term preview from history" className="mt-6 space-y-5 border-t border-[var(--rule)] pt-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 ref={heading} tabIndex={-1} className="font-semibold focus:outline-none">Preview for a new term</h3><p className="mt-1 text-sm text-[var(--secondary)]">{record.title} · {record.instructorName ?? "Instructor unrecorded"} · Source term {record.term}</p></div><button type="button" onClick={onClose} className="ui-button ui-button-subtle">Close preview</button></div>
    <p className="text-sm leading-6 text-[var(--secondary)]">Enter the new term’s actual schedule and enrollment. The source identifies the course and instructor; its old Class Number and meeting schedule are not reused.</p>
    <form onSubmit={(event) => void submit(event)} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className={labelStyle}>Course code<select required value={courseCode} onChange={(event) => { invalidate(); setCourseCode(event.target.value); }} className={fieldStyle}><option value="">Choose a source course code</option>{codes.map((code) => <option key={code} value={code}>{code}</option>)}</select></label>
        <label className={labelStyle}>Target term<input required name="historicalTargetTerm" value={targetTerm} pattern="[0-9]{4}(SP|SU|FA)" placeholder="For example, 2027SP" autoComplete="off" onChange={(event) => { invalidate(); setTargetTerm(event.target.value.toUpperCase()); }} className={fieldStyle}/></label>
        <label className={labelStyle}>Enrollment<input required name="historicalEnrollment" type="number" min="1" step="1" value={enrollment} onChange={(event) => { invalidate(); setEnrollment(event.target.value); }} className={fieldStyle}/></label>
        <label className={labelStyle}>Start date<input required name="historicalStartDate" type="date" value={startDate} onChange={(event) => { invalidate(); setStartDate(event.target.value); }} className={fieldStyle}/></label>
        <label className={labelStyle}>End date<input required name="historicalEndDate" type="date" value={endDate} min={startDate || undefined} onChange={(event) => { invalidate(); setEndDate(event.target.value); }} className={fieldStyle}/></label>
        <div className="grid grid-cols-2 gap-3"><label className={labelStyle}>Start time<input required name="historicalStartTime" type="time" value={start} onChange={(event) => { invalidate(); setStart(event.target.value); }} className={fieldStyle}/></label><label className={labelStyle}>End time<input required name="historicalEndTime" type="time" value={end} onChange={(event) => { invalidate(); setEnd(event.target.value); }} className={fieldStyle}/></label></div>
      </div>
      <fieldset><legend className="text-sm font-medium">Meeting days (required)</legend><div className="mt-2 flex flex-wrap gap-2">{weekdays.map((day) => <label key={day.value} className="flex min-h-11 items-center gap-2 rounded-lg border border-[var(--rule)] px-3 text-sm"><input type="checkbox" name="historicalMeetingDays" value={day.value} checked={days.includes(day.value)} onChange={(event) => { invalidate(); setDays((current) => event.target.checked ? [...current, day.value] : current.filter((value) => value !== day.value)); }}/>{day.label}</label>)}</div></fieldset>
      <div><label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" name="usePendingHistory" checked={usePendingHistory} onChange={(event) => { invalidate(); setUsePendingHistory(event.target.checked); }}/>Use pending published history</label><p className="text-xs leading-5 text-[var(--secondary)]">Off by default. Confirmed history supports continuity; pending published rooms are advisory after fairness and explicit preferences. Planning drafts receive no priority.</p></div>
      <div aria-live="polite">{error ? <p role="alert" className="notice notice-error">{error}</p> : null}{loading ? <p role="status" className="text-sm text-[var(--secondary)]">Checking the loaded schedule…</p> : null}</div>
      <button type="submit" disabled={loading || !codes.length} className="ui-button ui-button-primary">{loading ? "Generating preview…" : "Preview room assignment"}</button>
    </form>
    {preview ? <AssistantAnswer result={{ status: "DRAFT", mode: "tools", explanation: "Read-only preview from the selected historical source and your target schedule. Confirm current availability and term coverage before using the draft.", warnings: preview.plan.warnings, preview, activity: [{ tool: "preview_historical_course", status: "complete" }] }}/> : null}
  </section>;
}

export default function HistoryWorkspace({ canEdit = false }: { canEdit?: boolean } = {}) {
  const [query, setQuery] = useState("");
  const [beforeTerm, setBeforeTerm] = useState("");
  const [reviewStatus, setReviewStatus] = useState("");
  const [result, setResult] = useState<HistoricalEvidenceResult | null>(null);
  const [selected, setSelected] = useState<HistoricalEvidenceRecord | null>(null);
  const [reviewing, setReviewing] = useState<HistoricalEvidenceRecord | null>(null);
  const [savingReview, setSavingReview] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const didLoad = useRef(false);
  useEffect(() => () => { revision.current++; request.current?.abort(); }, [canEdit]);
  const invalidate = () => { revision.current++; request.current?.abort(); request.current = null; setResult(null); setSelected(null); setReviewing(null); setError(null); setMessage(null); setLoading(false); };
  const search = async (offset = 0, keepResults = false): Promise<void> => {
    if (!canEdit) return;
    revision.current++; request.current?.abort(); request.current = null;
    if (!keepResults) setResult(null);
    setSelected(null); setReviewing(null); setError(null);
    const startedAt = revision.current; const controller = new AbortController(); request.current = controller; setLoading(true);
    const params = new URLSearchParams({ offset: String(offset), limit: "25" });
    if (query.trim()) params.set("query", query.trim());
    if (beforeTerm) params.set("beforeTerm", beforeTerm);
    if (reviewStatus) params.set("reviewStatus", reviewStatus);
    try {
      const response = await fetch(`/api/planning/historical-evidence?${params}`, { signal: controller.signal, cache: "no-store" });
      const payload: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted || startedAt !== revision.current) return;
      if (!response.ok) throw new Error(errorMessage(payload) ?? `History search failed (HTTP ${response.status}). Try again.`);
      if (!isHistoricalEvidenceResult(payload)) throw new Error("The server returned incomplete historical evidence. Try again.");
      if (!payload.records.length && payload.offset > 0 && payload.matchedTotal > 0) {
        await search(Math.floor((payload.matchedTotal - 1) / payload.limit) * payload.limit, true); return;
      }
      setResult(payload);
    } catch (err) { if (!controller.signal.aborted && startedAt === revision.current) { if (keepResults) setResult(null); setError(err instanceof Error ? err.message : "Historical evidence could not be read. Try again."); } }
    finally { if (!controller.signal.aborted && startedAt === revision.current) { setLoading(false); request.current = null; } }
  };
  return <details className="view-panel min-w-0 p-5 sm:p-6" onToggle={(event) => { if (event.currentTarget.open && !didLoad.current && canEdit) { didLoad.current = true; void search(); } }}>
    <summary className={`cursor-pointer text-base font-semibold ${focusStyle}`}>Teaching history <span className="ml-2 text-sm font-normal text-[var(--secondary)]">Published sources &amp; new-term previews</span></summary>
    {!canEdit ? <p className="mt-4 text-sm text-[var(--secondary)]">Sign in with an authorized scheduler account to search historical evidence.</p> : <div className="mt-5 space-y-5">
      <p className="max-w-3xl text-sm leading-6 text-[var(--secondary)]">Find who taught a course and where it met. Sources retain their review status. Select a published record to preview a new term with actual dates, times and enrollment.</p>
      <form onSubmit={(event) => { event.preventDefault(); void search(); }} className="flex flex-wrap items-end gap-3">
        <label className={`${labelStyle} min-w-[min(100%,15rem)] flex-1`}>Course or instructor<input name="historicalQuery" type="search" maxLength={200} value={query} disabled={savingReview} placeholder="Course code, topic or instructor" onChange={(event) => { invalidate(); setQuery(event.target.value); }} className={fieldStyle}/></label>
        <label className={`${labelStyle} w-full sm:w-40`}>Before term<input name="historicalBeforeTerm" value={beforeTerm} disabled={savingReview} pattern="[0-9]{4}(SP|SU|FA)" placeholder="Optional, 2027SP" autoComplete="off" onChange={(event) => { invalidate(); setBeforeTerm(event.target.value.toUpperCase()); }} className={fieldStyle}/></label>
        <label className={`${labelStyle} w-full sm:w-44`}>Review status<select value={reviewStatus} disabled={savingReview} onChange={(event) => { invalidate(); setReviewStatus(event.target.value); }} className={fieldStyle}><option value="">All statuses</option><option value="PENDING">Pending review</option><option value="CONFIRMED">Confirmed</option><option value="REJECTED">Rejected</option></select></label>
        <button type="submit" disabled={loading || savingReview} className="ui-button ui-button-primary">{loading ? "Searching…" : "Search history"}</button>
      </form>
      <div aria-live="polite">{loading ? <p role="status" className="text-sm text-[var(--secondary)]">Reading historical source records…</p> : null}{message ? <p role="status" className="text-sm">{message}</p> : null}{error ? <p role="alert" className="notice notice-error">{error}</p> : null}</div>
      {result ? <section aria-label="Historical source search results" className="space-y-4">
        <div><h3 className="text-sm font-semibold">{result.matchedTotal} matching {result.matchedTotal === 1 ? "source" : "sources"}</h3><p className="mt-1 text-xs leading-5 text-[var(--secondary)]">{result.total} stored records · {result.counts.pending} Pending review · {result.counts.confirmed} Confirmed · {result.counts.rejected} Rejected · {result.counts.planningDrafts} planning drafts</p></div>
        {result.records.length ? result.records.map((record) => <HistoricalEvidenceCard key={record.id} record={record}><div className="mt-3 flex flex-wrap items-center gap-3">{record.evidenceKind === "published_course_schedule" && record.reviewStatus !== "REJECTED" && isSingleHistoricalInstructorName(record.instructorName) ? <button type="button" disabled={savingReview || loading} aria-pressed={selected?.id === record.id} onClick={() => { setReviewing(null); setSelected(record); }} className="ui-button ui-button-subtle">{selected?.id === record.id ? "Selected for preview" : "Preview in a new term"}</button> : <p className="text-xs text-[var(--secondary)]">Reference only. {record.reviewStatus === "REJECTED" ? "Rejected sources cannot be used for room previews." : record.evidenceKind === "historical_planning_draft" ? "Planning drafts cannot be used for room previews." : "An individual instructor identity is needed before previewing this source."}</p>}<button type="button" disabled={savingReview || loading} aria-expanded={reviewing?.id === record.id} onClick={() => { setSelected(null); setMessage(null); setReviewing(reviewing?.id === record.id ? null : record); }} className="ui-button ui-button-subtle">Review source</button></div>{reviewing?.id === record.id ? <HistoricalReviewForm key={`${record.id}:${record.reviewStatus}:${record.reviewedAt ?? "unreviewed"}`} record={reviewing} onBusy={setSavingReview} onClose={() => setReviewing(null)} onReload={() => search(result.offset, true)} onSaved={async () => { setMessage("Review saved."); await search(result.offset, true); }}/> : null}</HistoricalEvidenceCard>) : <p className="text-sm text-[var(--secondary)]">No matches. Try a course code, topic or instructor name, or clear the filters.</p>}
        <p className="text-xs leading-5 text-[var(--secondary)]">{result.note}</p>
        <nav aria-label="Historical evidence pages" className="flex flex-wrap items-center gap-3"><button type="button" disabled={loading || savingReview || result.offset === 0} onClick={() => void search(Math.max(0, result.offset - result.limit))} className="ui-button ui-button-subtle">Previous</button><span className="text-xs text-[var(--secondary)]">{result.records.length ? `${result.offset + 1}–${result.offset + result.records.length} of ${result.matchedTotal}` : "0 results"}</span><button type="button" disabled={loading || savingReview || !result.hasMore} onClick={() => void search(result.offset + result.limit)} className="ui-button ui-button-subtle">Next</button></nav>
      </section> : null}
      {selected ? <HistoricalPreviewForm key={selected.id} record={selected} onClose={() => setSelected(null)}/> : null}
    </div>}
  </details>;
}
