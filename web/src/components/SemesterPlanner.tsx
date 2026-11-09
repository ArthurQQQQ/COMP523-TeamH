"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { formatTimeRange } from "@/lib/scheduling";
import type { SemesterPreview } from "@/services/semester-planning";
import { isSemesterPreview } from "@/lib/planning-response";
import { downloadReview } from "@/lib/planning-export";

const MAX_CSV_BYTES = 100_000;
const DRAFT_KEY = "comp523.semester-planner.csv.v1";
const DRAFT_CHANGED = "comp523-semester-planner-draft-changed";
const EXAMPLE_CSV = [
  "id,title,enrollment,days,start,end,startDate,endDate,preferredBuilding",
  "DEMO-101,Fictional seminar,24,MWF,09:00,09:50,2027-01-11,2027-04-30,FB",
  "DEMO-102,Fictional workshop,45,TR,14:00,15:15,2027-01-11,2027-04-30,SN",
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
  const [csv, setCsv] = useState("");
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
      updateCsv(text);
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
        body: JSON.stringify({ csv }),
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
    <section aria-labelledby="semester-planner-heading" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="semester-planner-heading" className="text-lg font-semibold tracking-tight text-slate-900">Semester planning assistant</h2>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-600">Read-only planning</span>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        Propose rooms for a batch of courses against the loaded schedule. Generating a draft does not save assignments or change any calendar.
      </p>

      {!canEdit ? (
        <p className="mt-4 rounded-md bg-slate-50 p-3 text-sm text-slate-700">
          Sign in with an authorized admin account to upload courses and generate a planning draft.
        </p>
      ) : (
        <>
          <form className="mt-4 space-y-3" onSubmit={(event) => { event.preventDefault(); void generate(); }}>
            <div>
              <label htmlFor="semester-planner-csv" className="block text-sm font-medium text-slate-800">Course CSV</label>
              <p id="semester-planner-csv-help" className="mt-1 text-xs text-slate-600">
                Columns: id, title, enrollment, days, start, end, startDate, endDate, and optional preferredBuilding.
                Use MWF or TR, 24-hour HH:mm times, and YYYY-MM-DD dates in the loaded schedule&apos;s time zone. Maximum 100 KB.
              </p>
              <textarea
                id="semester-planner-csv"
                aria-describedby="semester-planner-csv-help"
                value={csv}
                onChange={(event) => updateCsv(event.target.value)}
                rows={6}
                spellCheck={false}
                placeholder="Paste a CSV with a header row, or load the fictional example below."
                className="mt-2 w-full rounded-md border border-slate-300 p-3 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-slate-700 hover:bg-slate-50">
                Upload CSV
                <input type="file" accept=".csv,text/csv,text/plain" onChange={(event) => { void uploadCsv(event); }} className="max-w-48 text-xs" />
              </label>
              <button type="button" onClick={() => updateCsv(EXAMPLE_CSV)} className="rounded-md border border-slate-300 px-3 py-2 text-slate-700 hover:bg-slate-50">
                Load fictional example
              </button>
              {savedDraft && (
                <button type="button" onClick={() => updateCsv(savedDraft.csv)} className="rounded-md border border-slate-300 px-3 py-2 text-slate-700 hover:bg-slate-50">
                  Restore saved draft
                </button>
              )}
              <button type="button" onClick={() => {
                invalidateResult();
                setCsv("");
                try {
                  window.localStorage.removeItem(DRAFT_KEY);
                  window.dispatchEvent(new Event(DRAFT_CHANGED));
                  setStorageError(null);
                } catch { setStorageError("The browser could not clear the saved draft."); }
              }} className="rounded-md border border-slate-300 px-3 py-2 text-slate-700 hover:bg-slate-50">Clear draft</button>
              <button type="submit" disabled={loading || !csv.trim()} className="rounded-md bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
                {loading ? "Generating draft…" : "Generate read-only draft"}
              </button>
            </div>
            <p className="text-xs text-slate-600" role="status">
              {storageError ?? (savedDraft ? `Saved in this browser: ${showTimestamp(savedDraft.savedAt)}. Restore is explicit; opening this page does not replace your draft.` : savedRaw ? "The saved draft could not be read. Your next edit will start a new local draft." : "Edits are saved in this browser. Restore a saved draft explicitly when returning.")}
            </p>
            {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p>}
            {loading && <p role="status" className="text-sm text-slate-600">Checking the requested course dates against the loaded schedule…</p>}
          </form>

          {result && (
            <div className="mt-5 space-y-4" aria-live="polite">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-slate-900">Your review draft</h3>
                <div className="flex gap-2">
                  <button type="button" onClick={() => downloadReview(result, "csv")} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Download CSV</button>
                  <button type="button" onClick={() => downloadReview(result, "json")} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Download JSON</button>
                </div>
              </div>
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                <p className="font-semibold">Draft proposals only. No rooms have been reserved.</p>
                <p className="mt-1">
                  These checks use loaded data and do not refresh Google Calendar or 25Live. The loaded schedule may not cover the full requested semester.
                  Verify coverage, freshness, approved current availability and permissions before any booking or calendar update.
                </p>
              </div>
              <div className="text-xs leading-6 text-slate-600">
                <p>Generated: {showTimestamp(result.generatedAt)}</p>
                <p>Configured Google Calendar mode: <strong>{result.sources.googleCalendarMode}</strong>. Last recorded sync: {showTimestamp(result.sources.lastGoogleSync)}.</p>
                <p>25Live source: <strong>{result.sources.twentyFiveLiveMode === "file" ? "ITS export snapshot" : result.sources.twentyFiveLiveMode}</strong>. Last recorded sync: {showTimestamp(result.sources.lastTwentyFiveLiveSync)}.</p>
                <p className="font-medium text-amber-800">Coverage unknown: {result.coverage.length} room/date checks need source verification.</p>
                <p>Configured modes and recorded sync times do not establish current live access, a successful refresh, or complete semester coverage.</p>
              </div>
              <p className="text-sm text-slate-800">
                <strong>{result.plan.summary.requested}</strong> requested · <strong>{result.plan.summary.proposed}</strong> proposed · <strong>{result.plan.summary.unassigned}</strong> unassigned
              </p>
              {result.plan.warnings.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-sm text-amber-900">
                  {result.plan.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              )}
              {result.plan.assignments.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="mb-2 text-left font-medium text-slate-800">Room proposals checked against the loaded schedule</caption>
                    <thead className="border-b border-slate-200 text-xs text-slate-600">
                      <tr>
                        <th scope="col">Course and request</th>
                        <th scope="col">Proposed room</th>
                        <th scope="col">Dates checked</th>
                        <th scope="col">Reasons</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.plan.assignments.map((assignment) => (
                        <tr key={assignment.request.id}>
                          <td className="align-top">
                            <p className="font-medium text-slate-900">{assignment.request.title}</p>
                            <p className="text-xs text-slate-600">{assignment.request.id} · {assignment.request.enrollment} students</p>
                            <p className="text-xs text-slate-600">{assignment.request.days.join("/")} {formatTimeRange(assignment.request.startMinute, assignment.request.endMinute)}</p>
                            <p className="text-xs text-slate-600">{assignment.request.startDate} to {assignment.request.endDate}</p>
                          </td>
                          <td className="align-top">
                            <p className="font-medium text-slate-900">{assignment.room.name}</p>
                            <p className="text-xs text-slate-600">Recorded capacity: {assignment.room.capacity}</p>
                          </td>
                          <td className="align-top text-slate-700">{assignment.datesChecked}</td>
                          <td className="align-top text-slate-700">
                            <ul className="list-disc space-y-1 pl-4">
                              {assignment.reasons.map((reason, index) => <li key={index}>{reason}</li>)}
                            </ul>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {result.plan.unassigned.length > 0 && (
                <div>
                  <h3 className="font-medium text-slate-900">Unassigned courses</h3>
                  <ul className="mt-2 space-y-3 text-sm">
                    {result.plan.unassigned.map((item) => (
                      <li key={item.request.id} className="border-l-2 border-amber-300 pl-3">
                        <p className="font-medium">{item.request.title} ({item.request.id})</p>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700">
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
