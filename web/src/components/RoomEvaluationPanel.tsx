"use client";

import { useState, type FormEvent } from "react";
import { evaluationDimensions, type RoomEvaluationHistory } from "@/lib/room-evaluations";

const labels = { overall: "Overall", equipment: "Equipment", acoustics: "Acoustics", layout: "Layout", accessibility: "Accessibility" };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export default function RoomEvaluationPanel({ canConfirm = true }: { canConfirm?: boolean }) {
  const [history, setHistory] = useState<RoomEvaluationHistory | null>(null);
  const [roomId, setRoomId] = useState("");
  const [correctionId, setCorrectionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const superseded = new Set(history?.evaluations.flatMap((evaluation) => [...(evaluation.supersedesId ? [evaluation.supersedesId] : []), ...(!evaluation.isCurrent ? [evaluation.id] : [])]) ?? []);
  const records = history?.evaluations.filter((evaluation) => evaluation.roomId === roomId) ?? [];
  const correction = records.find((evaluation) => evaluation.id === correctionId);
  const summary = history?.summaries.find((item) => item.roomId === roomId);

  async function load() {
    const response = await fetch("/api/planning/room-evaluations", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Room evaluations could not be loaded.");
    setHistory(result as RoomEvaluationHistory);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const score = (name: string) => data.get(name) ? Number(data.get(name)) : null;
    setBusy(true); setError(null); setNotice("");
    try {
      const response = await fetch("/api/planning/room-evaluations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        roomId, instructorId: String(data.get("instructor") || "") || null, term: String(data.get("term") || "").trim() || null,
        observedOn: data.get("observedOn"), ...Object.fromEntries(evaluationDimensions.map((dimension) => [dimension, score(dimension)])),
        comment: String(data.get("comment") || "").trim() || null, source: String(data.get("source") || "").trim(),
        confirmed: data.get("confirmed") === "on", supersedesId: correctionId || null,
      }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The observation could not be saved.");
      await load();
      setCorrectionId("");
      setNotice("Observation saved. Earlier versions remain in the history.");
    } catch (err) { setError(err instanceof Error ? err.message : "The observation could not be saved."); }
    finally { setBusy(false); }
  }

  return <details className="course-panel view-panel mb-5" onToggle={(event) => {
    if (event.currentTarget.open && !history && !busy) {
      setBusy(true); setError(null);
      void load().catch((err) => setError(err instanceof Error ? err.message : "History could not be loaded.")).finally(() => setBusy(false));
    }
  }}>
    <summary className="cursor-pointer text-base font-semibold">{canConfirm ? "Room evaluations and history" : "My room feedback"}</summary>
    <div className="space-y-4 py-4 text-sm">
      <p className="text-[var(--secondary)]">{canConfirm ? "Record dated observations. Confirmed scores inform review; they do not override scheduling constraints." : "Submit room feedback for scheduler confirmation. Only your linked instructor history is shown."}</p>
      {error && <p role="alert" className="notice notice-error">{error}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}
      {busy && <p role="status">Loading or saving observations…</p>}
      {!history && error && <button type="button" disabled={busy} className="ui-button" onClick={() => { setBusy(true); setError(null); void load().catch((err) => setError(err.message)).finally(() => setBusy(false)); }}>Retry history</button>}
      {history && <>
        <label className="block font-medium">Room to evaluate<select aria-label="Room to evaluate" value={roomId} onChange={(event) => { setRoomId(event.target.value); setCorrectionId(""); setNotice(""); }} className="ui-field mt-2"><option value="">Choose a room</option>{history.rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}</select></label>
        {summary && <>
          <section aria-label="Confirmed room evaluation summary" className="space-y-3 rounded-xl border border-[var(--rule)] p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3"><h3 className="text-base font-semibold">{summary.roomName}</h3><p className="font-medium text-[var(--accent)]">{summary.confirmed} confirmed · {summary.unconfirmed} unconfirmed</p></div>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">{evaluationDimensions.map((dimension) => <div key={dimension}><dt className="text-xs text-[var(--secondary)]">{labels[dimension]}</dt><dd className="mt-1 text-lg font-semibold">{summary.averages[dimension] === null ? "Unrecorded" : `${summary.averages[dimension]} / 5`}</dd></div>)}</dl>
            <p className="text-xs text-[var(--secondary)]">Current confirmed observations only. {summary.latestObservedOn ? `Latest observation: ${summary.latestObservedOn}.` : "No confirmed observation date."} {summary.corrections} corrections retained.</p>
          </section>
          <label className="block font-medium">Observation to record<select aria-label="Observation to correct" className="ui-field mt-2" value={correctionId} onChange={(event) => setCorrectionId(event.target.value)}><option value="">Record a new observation</option>{records.filter((evaluation) => !superseded.has(evaluation.id) && (canConfirm || !evaluation.confirmed)).map((evaluation) => <option key={evaluation.id} value={evaluation.id}>Correct {evaluation.observedOn} · {evaluation.overall}/5 · {evaluation.source}</option>)}</select></label>
          <form key={`${roomId}-${correctionId}`} onSubmit={(event) => void save(event)} className="grid gap-3 sm:grid-cols-2">
            <label>Observation date<input aria-label="Room observation date" type="date" name="observedOn" required max={today()} defaultValue={correction?.observedOn ?? today()} className="ui-field mt-1"/></label>
            <label>Term (optional)<input aria-label="Room evaluation term" name="term" pattern="[0-9]{4}(SP|SU|FA)" placeholder="2026FA" defaultValue={correction?.term ?? ""} className="ui-field mt-1"/></label>
            {canConfirm && <label>Instructor (optional)<select aria-label="Room evaluation instructor" name="instructor" defaultValue={correction?.instructorId ?? ""} className="ui-field mt-1"><option value="">Not linked</option>{history.instructors.map((instructor) => <option key={instructor.id} value={instructor.id}>{instructor.name}</option>)}</select></label>}
            <label>Source<input aria-label="Room observation source" name="source" required maxLength={200} placeholder="Site visit, dated feedback or source reference" defaultValue={correction?.source ?? ""} className="ui-field mt-1"/></label>
            <fieldset className="grid gap-3 sm:col-span-2 sm:grid-cols-5"><legend className="mb-2 font-medium">Scores: 1 poor, 5 excellent</legend>{evaluationDimensions.map((dimension) => <label key={dimension}>{labels[dimension]}{dimension === "overall" ? " *" : ""}<select aria-label={`${labels[dimension]} room score`} name={dimension} required={dimension === "overall"} defaultValue={correction?.[dimension] ?? ""} className="ui-field mt-1"><option value="">Unrecorded</option>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>)}</fieldset>
            <label className="sm:col-span-2">Observation notes<textarea aria-label="Room observation notes" name="comment" maxLength={2000} rows={2} defaultValue={correction?.comment ?? ""} className="ui-field mt-1"/></label>
            {canConfirm && <label className="flex min-h-11 items-center gap-2 sm:col-span-2"><input aria-label="Confirmed room observation" name="confirmed" type="checkbox" defaultChecked={correction?.confirmed ?? false}/>Confirmed observation with the source checked</label>}
            <button disabled={busy} className="ui-button ui-button-primary">{correctionId ? "Save correction" : "Record room observation"}</button>
          </form>
          <details className="border-t border-[var(--rule)] pt-3"><summary className="min-h-11 font-medium">Observation history ({records.length})</summary>
            {!records.length ? <p className="py-3 text-[var(--secondary)]">No observations recorded. No performance score is inferred from bookings.</p> : <ul className="space-y-3 py-3">{records.slice(0, 100).map((evaluation) => <li key={evaluation.id} className="space-y-1 border-b border-[var(--rule)] pb-3"><p className="font-medium">{evaluation.observedOn} · {evaluation.overall}/5 · {superseded.has(evaluation.id) ? "Corrected version" : evaluation.confirmed ? "Confirmed" : "Unconfirmed"}</p><p className="text-[var(--secondary)]">{evaluation.source}{evaluation.term ? ` · ${evaluation.term}` : ""}{evaluation.instructorName ? ` · ${evaluation.instructorName}` : ""}</p>{evaluation.comment && <p className="whitespace-pre-wrap break-words">{evaluation.comment}</p>}<p className="break-all text-xs text-[var(--secondary)]">Recorded by {evaluation.recordedBy} at {new Date(evaluation.createdAt).toLocaleString()}{evaluation.supersedesId ? ` · Corrects ${evaluation.supersedesId}` : ""}</p></li>)}</ul>}
            {records.length > 100 && <p className="text-xs text-[var(--secondary)]">Showing the latest 100 records. Export includes the complete history.</p>}
          </details>
          <div className="flex flex-wrap gap-2"><a className="ui-button" download href={`/api/planning/room-evaluations?format=csv&roomId=${encodeURIComponent(roomId)}`}>Export room history CSV</a><a className="ui-button" download href={`/api/planning/room-evaluations?format=json&roomId=${encodeURIComponent(roomId)}`}>Export room history JSON</a></div>
        </>}
      </>}
    </div>
  </details>;
}
