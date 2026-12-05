"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import type { AnnualCsvSummary, AnnualCsvPreview, AnnualCsvImported, AnnualCsvHistory } from "@/lib/annual-csv";

const MAX_FILE_BYTES = 10_000_000;
const endpoint = "/api/imports/annual-csv";
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const digest = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
function validSummary(value: unknown): value is AnnualCsvSummary {
  return object(value) && count(value.year) && value.year >= 1900 && value.year <= 2200 && text(value.filename) &&
    (value.sourceKind === undefined || value.sourceKind === "its_export" || value.sourceKind === "department_table") &&
    ["rows", "courses", "bookings", "rooms", "omittedRows"].every((key) => count(value[key])) && strings(value.terms) &&
    text(value.from) && text(value.to) && strings(value.notes);
}
function validPreview(value: unknown): value is AnnualCsvPreview {
  return object(value) && value.kind === "preview" && digest(value.digest) && validSummary(value.summary);
}
function validImported(value: unknown): value is AnnualCsvImported {
  return object(value) && value.kind === "imported" && digest(value.digest) && validSummary(value.summary) && object(value.result) &&
    ["created", "updated", "unchanged", "keptLocal"].every((key) => count((value.result as Record<string, unknown>)[key])) &&
    object(value.result.bookings) && ["created", "updated", "unchanged"].every((key) => count(((value.result as Record<string, unknown>).bookings as Record<string, unknown>)[key])) && strings(value.result.notes);
}
function validHistory(value: unknown): value is AnnualCsvHistory {
  return object(value) && value.limit === 20 && Array.isArray(value.imports) && value.imports.length <= 20 && value.imports.every((item) => object(item) && text(item.id) && count(item.year) && text(item.filename) && digest(item.digest) && text(item.importedAt) && text(item.actorEmail) && validSummary(item.summary));
}
const serverError = (value: unknown, fallback: string) => object(value) && text(value.error) ? value.error : fallback;

export default function AnnualCsvImportPanel({ initialYear }: { initialYear: number }) {
  const router = useRouter();
  const [year, setYear] = useState(String(initialYear));
  const [file, setFile] = useState<{ filename: string; csv: string } | null>(null);
  const [preview, setPreview] = useState<AnnualCsvPreview | null>(null);
  const [imported, setImported] = useState<AnnualCsvImported | null>(null);
  const [busy, setBusy] = useState<"reading" | "previewing" | "importing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<AnnualCsvHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const revision = useRef(0);
  const historyRevision = useRef(0);
  const fileRevision = useRef(0);
  const mounted = useRef(true);
  const active = useRef<AbortController | null>(null);
  const historyRequest = useRef<AbortController | null>(null);
  const historyDetails = useRef<HTMLDetailsElement | null>(null);
  const yearNumber = Number(year);
  const validYear = /^\d{4}$/.test(year) && Number.isInteger(yearNumber) && yearNumber >= 1900 && yearNumber <= 2200;
  const importing = busy === "importing";
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current?.abort(); historyRequest.current?.abort(); };
  }, []);

  function invalidate() {
    revision.current++;
    active.current?.abort();
    active.current = null;
    setPreview(null); setImported(null); setError(null); setNotice(""); setBusy(null);
    return revision.current;
  }
  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0];
    const version = ++fileRevision.current;
    invalidate();
    setFile(null);
    if (!selected) return;
    const filename = selected.name.trim();
    if (!/\.csv$/i.test(filename) || filename.length < 5 || filename.length > 255 || /[\\/\u0000-\u001f\u007f]/.test(filename)) { setError("Choose a CSV file with a short file name."); return; }
    if (selected.size > MAX_FILE_BYTES) { setError("Choose a CSV file no larger than 10 MB."); return; }
    if (!selected.size) { setError("Choose a CSV file containing event rows."); return; }
    setBusy("reading");
    try {
      const csv = new TextDecoder("utf-8", { fatal: true }).decode(await selected.arrayBuffer());
      if (mounted.current && version === fileRevision.current) setFile({ filename, csv });
    } catch { if (mounted.current && version === fileRevision.current) setError("The file could not be read. Save it as a UTF-8 CSV and try again."); }
    finally { if (mounted.current && version === fileRevision.current) setBusy(null); }
  }
  async function loadHistory() {
    const version = ++historyRevision.current;
    historyRequest.current?.abort();
    const controller = new AbortController();
    historyRequest.current = controller;
    setHistoryLoading(true); setHistoryError(null);
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(serverError(payload, "Recent CSV imports could not be loaded."));
      if (!validHistory(payload)) throw new Error("Recent import records were incomplete. Reload them to try again.");
      if (mounted.current && version === historyRevision.current) setHistory(payload);
    } catch (cause) { if (mounted.current && version === historyRevision.current && !controller.signal.aborted) setHistoryError(cause instanceof Error ? cause.message : "Recent imports could not be loaded."); }
    finally { if (mounted.current && version === historyRevision.current) setHistoryLoading(false); }
  }
  async function submit(action: "preview" | "import") {
    if (!file || !validYear || busy || (action === "import" && !preview)) return;
    const version = ++revision.current;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(action === "preview" ? "previewing" : "importing"); setError(null); setNotice("");
    if (action === "preview") { setPreview(null); setImported(null); }
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal, body: JSON.stringify({ action, year: yearNumber, filename: file.filename, csv: file.csv, ...(action === "import" ? { previewDigest: preview!.digest } : {}) }) });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error(serverError(payload, "The CSV request could not be completed."));
      if (!mounted.current || version !== revision.current) return;
      if (action === "preview") {
        if (!validPreview(payload) || payload.summary.year !== yearNumber || payload.summary.filename !== file.filename) throw new Error("The CSV preview was incomplete. Preview the file again.");
        setPreview(payload);
      } else {
        if (!validImported(payload) || payload.summary.year !== yearNumber || payload.summary.filename !== file.filename) throw new Error("The import response was incomplete.");
        setImported(payload); setPreview(null);
        setNotice("CSV imported. Previous years and existing local edits were retained.");
        void loadHistory(); router.refresh();
      }
    } catch (cause) {
      if (mounted.current && version === revision.current && !controller.signal.aborted) {
        const message = cause instanceof Error ? cause.message : "The request could not be completed.";
        setError(action === "import" ? `${message} Check recent CSV imports before retrying; the import status may need review.` : message);
        if (action === "import") { if (historyDetails.current) historyDetails.current.open = true; void loadHistory(); }
      }
    } finally { if (mounted.current && version === revision.current) { setBusy(null); active.current = null; } }
  }
  return <details className="annual-csv-panel course-panel view-panel mb-5" onToggle={(event) => { if (event.currentTarget.open && !history && !historyLoading) void loadHistory(); }}>
    <summary className="min-h-11 cursor-pointer text-base font-semibold">Yearly CSV import</summary>
    <section aria-label="Yearly CSV import workspace" className="space-y-4 py-4 text-sm">
      <p className="text-[var(--secondary)]">Upload an ITS export or department course table, review it, then add it to the schedule.</p>
      <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
        <label>Calendar year<input aria-label="CSV calendar year" type="number" inputMode="numeric" min={1900} max={2200} step={1} value={year} disabled={importing} className="ui-field mt-1 min-h-11 w-full" onChange={(event) => { invalidate(); setYear(event.target.value); }}/></label>
        <label>Schedule CSV<input aria-label="Annual CSV file" type="file" accept=".csv,text/csv" disabled={importing} className="ui-field mt-1 min-h-11 w-full min-w-0 max-w-full" onChange={(event) => void chooseFile(event)}/></label>
      </div>
      <div className="flex flex-wrap items-center gap-3"><button className="ui-button min-h-11" type="button" disabled={!file || !validYear || Boolean(busy)} onClick={() => void submit("preview")}>{busy === "reading" ? "Reading CSV…" : busy === "previewing" ? "Previewing…" : "Preview CSV"}</button><a className="inline-flex min-h-11 items-center text-[var(--accent)] underline-offset-4 hover:underline" href="/annual-csv-example.csv" download>Download example CSV</a><a className="inline-flex min-h-11 items-center text-[var(--accent)] underline-offset-4 hover:underline" href="/department-course-example.csv" download>Department table template</a><span className="text-xs text-[var(--secondary)]">UTF-8 · Up to 10 MB</span></div>
      {error && <p role="alert" className="notice notice-error">{error}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}
      {preview && <section aria-label="Annual CSV preview" className="space-y-3 border-t border-[var(--rule)] pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="break-all font-semibold">{preview.summary.filename}</h3><span className="font-medium text-[var(--accent)]">{preview.summary.year} snapshot</span></div>
        <p aria-label="Detected CSV format" className="text-sm font-medium text-[var(--accent)]">{preview.summary.sourceKind === "department_table" ? "Department course table snapshot" : "ITS / 25Live export snapshot"}</p>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[["CSV rows", preview.summary.rows], ["Courses", preview.summary.courses], ["Other bookings", preview.summary.bookings], ["Rooms", preview.summary.rooms]].map(([label, value]) => <div key={label}><dt className="text-xs text-[var(--secondary)]">{label}</dt><dd className="mt-1 text-xl font-semibold">{value}</dd></div>)}</dl>
        <p>Observed dates: <strong className="font-medium">{preview.summary.from} – {preview.summary.to}</strong><span className="mt-1 block text-xs text-[var(--secondary)]">These dates do not establish complete yearly coverage.</span></p>
        <p className="text-xs text-[var(--secondary)]">Terms: {preview.summary.terms.join(", ") || "No course terms"}. {preview.summary.omittedRows} rows omitted.</p>
        <p className="text-xs text-[var(--secondary)]">Previous years and existing local edits are kept. Missing rows are not automatically removed.</p>
        {preview.summary.notes.length > 0 && <details className="evidence-details"><summary className="min-h-11">Import notes ({preview.summary.notes.length})</summary><ul className="space-y-2 py-2 text-xs text-[var(--secondary)]">{preview.summary.notes.map((note, index) => <li key={index} className="break-words">{note}</li>)}</ul></details>}
        <button type="button" className="ui-button ui-button-primary min-h-11" disabled={Boolean(busy)} onClick={() => void submit("import")}>{importing ? "Importing reviewed CSV…" : "Import reviewed CSV"}</button>
      </section>}
      {imported && <section aria-label="Annual CSV import result" className="space-y-2 border-t border-[var(--rule)] pt-4"><h3 className="font-semibold">{imported.summary.year} import saved</h3><p>{imported.result.created} course meetings added · {imported.result.updated} updated · {imported.result.unchanged} unchanged · {imported.result.keptLocal} local edits kept</p><p className="text-xs text-[var(--secondary)]">Other bookings: {imported.result.bookings.created} added, {imported.result.bookings.updated} updated, {imported.result.bookings.unchanged} unchanged.</p>{imported.result.notes.length > 0 && <details className="evidence-details"><summary className="min-h-11">Import result notes</summary><ul className="space-y-2 py-2 text-xs text-[var(--secondary)]">{imported.result.notes.map((note, index) => <li key={index} className="break-words">{note}</li>)}</ul></details>}</section>}
      <details ref={historyDetails} className="border-t border-[var(--rule)] pt-3"><summary className="min-h-11 cursor-pointer font-medium">Recent CSV imports</summary><div aria-label="Recent annual CSV imports" className="space-y-3 py-3"><p className="text-xs text-[var(--secondary)]">Latest 20 successful uploads. Files are recorded as dated snapshots.</p>{historyLoading && <p>Loading recent imports…</p>}{historyError && <p role="alert" className="notice notice-error">{historyError}</p>}{history && !history.imports.length && <p className="text-[var(--secondary)]">No annual CSV imports recorded yet.</p>}{history?.imports.map((item) => <article key={item.id} className="space-y-1 border-t border-[var(--rule)] pt-3"><p className="break-all font-semibold">{item.year} · {item.filename}</p><p className="text-xs text-[var(--secondary)]">{item.summary.sourceKind === "department_table" ? "Department table snapshot" : "ITS / 25Live export snapshot"} · {new Date(item.importedAt).toLocaleString()} · {item.summary.courses} courses · {item.summary.bookings} other bookings</p><details className="text-xs text-[var(--secondary)]"><summary className="min-h-11">Upload provenance</summary><p className="break-words">Uploaded by {item.actorEmail}</p><p className="mt-1 break-all">SHA-256: {item.digest}</p><p className="mt-1">Observed dates: {item.summary.from} – {item.summary.to}</p></details></article>)}<button type="button" className="ui-button min-h-11" disabled={historyLoading} onClick={() => void loadHistory()}>Reload import history</button></div></details>
    </section>
  </details>;
}
