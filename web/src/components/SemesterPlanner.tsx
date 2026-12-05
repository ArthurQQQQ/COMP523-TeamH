"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { formatTimeRange } from "@/lib/scheduling";
import type { SemesterPreview } from "@/services/semester-planning";
import { isSemesterPreview } from "@/lib/planning-response";
import { downloadReview } from "@/lib/planning-export";
import { PlanningInsights } from "./AssistantEvidence";
import type { AllocationPolicy } from "@/lib/semester-planner";

const MAX_CSV_BYTES = 100_000;
const DRAFT_KEY = "comp523.semester-planner.csv.v1";
const DRAFT_CHANGED = "comp523-semester-planner-draft-changed";
const focusStyle = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#247da5]";
const EXAMPLE_CSV = [
  "id,title,enrollment,days,start,end,startDate,endDate,preferredBuilding,excludedDates",
  "DEMO-101,Fictional seminar,24,MWF,09:00,09:50,2027-01-11,2027-04-30,FB,2027-03-15|2027-03-17",
  "DEMO-102,Fictional workshop,45,TR,14:00,15:15,2027-01-11,2027-04-30,SN,",
].join("\n");

interface StoredDraft {
  version: 1;
  csv: string;
  savedAt: string;
}

function subscribeToDraft(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === DRAFT_KEY || event.key === null) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(DRAFT_CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(DRAFT_CHANGED, onChange);
  };
}

function getDraftSnapshot(): string | null {
  try {
    return window.localStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
}

function getServerDraftSnapshot() {
  return null;
}

function parseStoredDraft(raw: string | null): StoredDraft | null {
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw) as Partial<StoredDraft>;
    if (
      draft.version !== 1 ||
      typeof draft.csv !== "string" ||
      typeof draft.savedAt !== "string" ||
      new TextEncoder().encode(draft.csv).length > MAX_CSV_BYTES
    ) return null;
    return draft as StoredDraft;
  } catch {
    return null;
  }
}

function errorMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const value = payload as { error?: unknown; message?: unknown };
  if (typeof value.error === "string") return value.error;
  if (value.error && typeof value.error === "object" && "message" in value.error && typeof value.error.message === "string") {
    return value.error.message;
  }
  return typeof value.message === "string" ? value.message : null;
}

function showTimestamp(value: string | null): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function SemesterPlanner({ canEdit }: { canEdit: boolean }) {
  const [policy, setPolicy] = useState<AllocationPolicy>("balanced");
  const [csv, setCsv] = useState("");
  const [undoDraft, setUndoDraft] = useState<{ csv: string; message: string } | null>(null);
  const [result, setResult] = useState<SemesterPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const savedRaw = useSyncExternalStore(subscribeToDraft, getDraftSnapshot, getServerDraftSnapshot);
  const savedDraft = useMemo(() => parseStoredDraft(savedRaw), [savedRaw]);

  useEffect(() => () => {
    revision.current += 1;
    controller.current?.abort();
  }, []);

  const invalidateResult = () => {
    revision.current += 1;
    controller.current?.abort();
    controller.current = null;
    setResult(null);
    setError(null);
    setLoading(false);
  };

  const updateCsv = (next: string) => {
    invalidateResult();
    setCsv(next);
    // Save only after an explicit edit/upload/restore. Mounting never replaces a saved draft.
    try {
      if (new TextEncoder().encode(next).length > MAX_CSV_BYTES) {
        setStorageError("This input exceeds 100 KB and has not been saved. Shorten it before generating a draft.");
        return;
      }
      const draft: StoredDraft = { version: 1, csv: next, savedAt: new Date().toISOString() };
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      window.dispatchEvent(new Event(DRAFT_CHANGED));
      setStorageError(null);
    } catch {
      setStorageError("Your browser could not save this draft. Keep a copy of the CSV before leaving this page.");
    }
  };

  const replaceCsv = (next: string) => {
    const previous = csv.trim() ? csv : savedDraft?.csv ?? "";
    setUndoDraft(previous.trim() && previous !== next ? { csv: previous, message: "Course requests replaced." } : null);
    updateCsv(next);
  };

  const uploadCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    invalidateResult();
    const startedAt = revision.current;
    if (file.size > MAX_CSV_BYTES) {
      setError("Choose a CSV file no larger than 100 KB.");
      return;
    }
    try {
      const text = await file.text();
      if (revision.current !== startedAt) return;
      replaceCsv(text);
    } catch {
      if (revision.current === startedAt) setError("The file could not be read. Try pasting the CSV text instead.");
    }
  };

  const generate = async () => {
    if (!canEdit) return;
    invalidateResult();
    if (!csv.trim()) {
      setError("Paste or upload the courses to plan first.");
      return;
    }
    if (new TextEncoder().encode(csv).length > MAX_CSV_BYTES) {
      setError("The CSV must be no larger than 100 KB.");
      return;
    }
    const startedAt = revision.current;
    const request = new AbortController();
    controller.current = request;
    setLoading(true);
    try {
      const response = await fetch("/api/planning/semester", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv, policy }),
        signal: request.signal,
      });
      const payload: unknown = await response.json().catch(() => null);
      if (revision.current !== startedAt || request.signal.aborted) return;
      if (!response.ok) {
        throw new Error(errorMessage(payload) ?? `The draft could not be generated (HTTP ${response.status}).`);
      }
      if (!isSemesterPreview(payload)) throw new Error("The server returned an incomplete draft. Please try again.");
      setResult(payload);
    } catch (err) {
      if (revision.current !== startedAt || request.signal.aborted) return;
      setError(err instanceof Error ? err.message : "The request failed. Please try again.");
    } finally {
      if (revision.current === startedAt && !request.signal.aborted) {
        setLoading(false);
        controller.current = null;
      }
    }
  };

  return (
    <section aria-labelledby="semester-planner-heading" className="view-panel min-w-0 overflow-hidden">
      <header className="border-b border-[#dfe7eb] px-5 py-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="semester-planner-heading" className="text-base font-semibold text-[#182c35]">Course requests</h2>
          <span className="rounded-md bg-[#edf6fb] px-2 py-1 text-xs font-medium text-[#247da5]">Read-only planning</span>
        </div>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#617583]">Import a batch of courses to prepare room proposals. You can review and export the draft before taking any booking action.</p>
      </header>

      {!canEdit ? (
        <p className="px-5 py-6 text-sm leading-6 text-[#617583] sm:px-6">
          Sign in with an authorized admin account to upload courses and generate a planning draft.
        </p>
      ) : (
        <>
          <form className="space-y-4 p-5 sm:p-6" onSubmit={(event) => { event.preventDefault(); void generate(); }}>
            <label className="block text-sm font-medium">Allocation policy<select aria-label="Semester allocation policy" value={policy} onChange={(event) => { invalidateResult(); setPolicy(event.target.value as AllocationPolicy); }} className="ui-field mt-2 w-full"><option value="balanced">Balanced preferences</option><option value="continuity">Preserve room continuity</option><option value="teaching-continuity">Verified teaching continuity</option><option value="historical-evidence">Consider pending published history</option></select></label>
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label htmlFor="semester-planner-csv" className="text-sm font-medium text-[#182c35]">Course CSV</label>
                <div className="flex flex-wrap gap-2">
                  <label className="ui-button cursor-pointer text-xs focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-[#247da5]">
                    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4" aria-hidden="true"><path d="M10 13V3m0 0L6 7m4-4 4 4M4 12v4a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    Upload CSV
                    <input type="file" name="courseCsvUpload" accept=".csv,text/csv,text/plain" onChange={(event) => { void uploadCsv(event); }} className="sr-only" />
                  </label>
                  <button type="button" onClick={() => replaceCsv(EXAMPLE_CSV)} className="ui-button text-xs">Load fictional example</button>
                </div>
              </div>
              <p id="semester-planner-csv-help" className="mt-3 text-xs leading-5 text-[#617583]">Paste a header row and course requests, or upload a file up to 100 KB.</p>
              <textarea
                id="semester-planner-csv"
                name="courseCsv"
                autoComplete="off"
                aria-describedby="semester-planner-csv-help"
                value={csv}
                onChange={(event) => { setUndoDraft(null); updateCsv(event.target.value); }}
                rows={7}
                spellCheck={false}
                placeholder="id,title,enrollment,days,start,end,startDate,endDate,preferredBuilding,excludedDates"
                className="ui-field mt-2 w-full min-w-0 resize-y font-mono text-xs leading-6"
              />
              <details className="mt-2 text-xs leading-5 text-[#617583]">
                <summary className={`w-fit cursor-pointer rounded ${focusStyle}`}>CSV format</summary>
                <p className="mt-2 max-w-2xl break-words">Include id, title, enrollment, days, start, end, startDate and endDate. Use MWF or TR, 24-hour HH:mm times, and YYYY-MM-DD dates. Optional columns include term, classNumber, instructorId, preferredBuilding, preferredRoomIds, requiredFeatures and excludedDates. Separate room IDs, features and excluded dates with |. Copy instructor and room IDs from Courses records. Use the term and Class Number together to replan a recorded section.</p>
              </details>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#dfe7eb] pt-4">
              <div className="flex flex-wrap gap-2">
                {savedDraft && (
                  <button type="button" onClick={() => replaceCsv(savedDraft.csv)} className="ui-button text-xs">Restore saved draft</button>
                )}
                <button type="button" onClick={() => {
                  const previous = csv.trim() ? csv : savedDraft?.csv ?? "";
                  if (previous.trim()) setUndoDraft({ csv: previous, message: "Draft cleared." });
                  invalidateResult();
                  setCsv("");
                  try {
                    window.localStorage.removeItem(DRAFT_KEY);
                    window.dispatchEvent(new Event(DRAFT_CHANGED));
                    setStorageError(null);
                  } catch { setStorageError("The browser could not clear the saved draft."); }
                }} className="ui-button ui-button-subtle text-xs">Clear draft</button>
              </div>
              <button type="submit" disabled={loading || !csv.trim()} className="ui-button ui-button-primary max-sm:w-full max-sm:justify-center">
                {loading ? "Generating draft…" : "Generate read-only draft"}
              </button>
            </div>
            {undoDraft && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#edf6fb] px-3 py-2">
                <p role="status" className="text-xs leading-5 text-[#247da5]">{undoDraft.message} Your previous CSV is available to restore.</p>
                <button type="button" onClick={() => { updateCsv(undoDraft.csv); setUndoDraft(null); }} className="ui-button ui-button-subtle text-xs">Undo</button>
              </div>
            )}
            <p className={`text-xs leading-5 ${storageError ? "text-amber-900" : "text-[#617583]"}`} role="status">
              {storageError ?? (savedDraft ? `Saved in this browser: ${showTimestamp(savedDraft.savedAt)}. Use Restore saved draft to load it.` : savedRaw ? "The saved draft could not be read. Your next edit will start a new local draft." : "Edits are saved in this browser. Restore them when you return.")}
            </p>
            {error && <p role="alert" className="notice notice-error">{error}</p>}
            {loading && <p role="status" className="rounded-lg bg-[#edf6fb] px-3 py-3 text-sm leading-6 text-[#247da5]">Checking the requested course dates against the loaded schedule…</p>}
          </form>

          {result && (
            <div className="space-y-5 border-t border-[#dfe7eb] p-5 sm:p-6" aria-live="polite">
              <PlanningInsights preview={result}/>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-[#182c35]">Your review draft</h3>
                  <p className="mt-1 text-xs text-[#617583]">Generated {showTimestamp(result.generatedAt)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => downloadReview(result, "csv")} className="ui-button text-xs">Download CSV</button>
                  <button type="button" onClick={() => downloadReview(result, "json")} className="ui-button text-xs">Download JSON</button>
                </div>
              </div>
              <dl className="grid grid-cols-3 divide-x divide-[#dfe7eb] border-y border-[#dfe7eb] py-4">
                {[{ label: "Requested", value: result.plan.summary.requested }, { label: "Proposed", value: result.plan.summary.proposed }, { label: "Unassigned", value: result.plan.summary.unassigned }].map((item) => (
                  <div key={item.label} className="min-w-0 px-3 first:pl-0 sm:px-5"><dt className="text-xs text-[#617583]">{item.label}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums text-[#182c35]">{item.value}</dd></div>
                ))}
              </dl>
              <div className="notice notice-warning">
                <p className="font-medium">Draft proposals only. No rooms have been reserved.</p>
                <p className="mt-1">Coverage unknown: {result.coverage.length} room/date checks need source verification. Recheck source freshness, approved current availability and permissions before booking.</p>
              </div>
              <div className="text-xs leading-5 text-[#617583]">
                <div className="flex flex-wrap gap-x-5 gap-y-1"><p>Google Calendar: <strong className="font-medium text-[#182c35]">{result.sources.googleCalendarMode}</strong></p><p>25Live: <strong className="font-medium text-[#182c35]">{result.sources.twentyFiveLiveMode === "file" ? "ITS export snapshot" : result.sources.twentyFiveLiveMode}</strong></p></div>
                <details className="mt-3">
                  <summary className={`w-fit cursor-pointer rounded ${focusStyle}`}>Source freshness and coverage</summary>
                  <div className="mt-2 space-y-1">
                    <p>Last recorded Google Calendar sync: {showTimestamp(result.sources.lastGoogleSync)}.</p>
                    <p>Last recorded 25Live sync: {showTimestamp(result.sources.lastTwentyFiveLiveSync)}.</p>
                    {result.sources.lastDepartmentTableImport ? <p>Last department table import: {showTimestamp(result.sources.lastDepartmentTableImport)} · snapshot only.</p> : null}
                    <p className="max-w-2xl">These checks use loaded data and do not refresh Google Calendar or 25Live. Configured modes and sync times do not establish current live access or complete semester coverage.</p>
                  </div>
                </details>
              </div>
              {result.plan.warnings.length > 0 && (
                <details className="notice notice-warning">
                  <summary className={`cursor-pointer rounded font-medium ${focusStyle}`}>Review notes ({result.plan.warnings.length})</summary>
                  <ul className="mt-3 list-disc space-y-2 pl-4">{result.plan.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
                </details>
              )}
              {result.plan.assignments.length > 0 && (
                <div className="min-w-0 overflow-x-auto rounded-lg border border-[#dfe7eb]">
                  <table className="w-full min-w-[650px] text-left text-sm">
                    <caption className="border-b border-[#dfe7eb] px-4 py-3 text-left text-sm font-medium text-[#182c35]">Room proposals checked against the loaded schedule</caption>
                    <thead className="border-b border-[#dfe7eb] bg-[#f5f8fa] text-xs font-medium text-[#617583]">
                      <tr>
                        <th scope="col" className="px-4 py-3 font-medium">Course and request</th>
                        <th scope="col" className="px-4 py-3 font-medium">Proposed room</th>
                        <th scope="col" className="px-4 py-3 font-medium">Dates checked</th>
                        <th scope="col" className="px-4 py-3 font-medium">Reasons</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#dfe7eb]">
                      {result.plan.assignments.map((assignment) => (
                        <tr key={assignment.request.id}>
                          <td className="min-w-56 max-w-80 px-4 py-4 align-top">
                            <p className="break-words font-medium text-[#182c35]">{assignment.request.title}</p>
                            <p className="mt-1 break-words text-xs leading-5 text-[#617583]">{assignment.request.id} · {assignment.request.enrollment} students</p>
                            <p className="mt-2 text-xs leading-5 text-[#617583]">{assignment.request.days.join("/")} {formatTimeRange(assignment.request.startMinute, assignment.request.endMinute)}</p>
                            <p className="text-xs leading-5 text-[#617583]">{assignment.request.startDate} to {assignment.request.endDate}</p>
                          </td>
                          <td className="min-w-36 px-4 py-4 align-top">
                            <p className="font-medium text-[#247da5]">{assignment.room.name}</p>
                            <p className="mt-1 text-xs leading-5 text-[#617583]">{assignment.room.capacity} recorded seats</p>
                          </td>
                          <td className="px-4 py-4 align-top tabular-nums text-[#182c35]">{assignment.datesChecked}</td>
                          <td className="min-w-40 max-w-72 px-4 py-4 align-top text-xs leading-5 text-[#617583]">
                            <details><summary className={`w-fit cursor-pointer rounded ${focusStyle}`}>View reasoning</summary><ul className="mt-2 list-disc space-y-2 pl-4">{assignment.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul></details>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {result.plan.unassigned.length > 0 && (
                <div>
                  <h4 className="text-sm font-medium text-[#182c35]">Unassigned courses</h4>
                  <ul className="mt-3 space-y-4 text-sm">
                    {result.plan.unassigned.map((item) => (
                      <li key={item.request.id} className="border-l-2 border-amber-300 pl-3">
                        <p className="break-words font-medium text-[#182c35]">{item.request.title} ({item.request.id})</p>
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-[#617583]">
                          {item.reasons.map((reason, index) => <li key={index}>{reason}</li>)}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
