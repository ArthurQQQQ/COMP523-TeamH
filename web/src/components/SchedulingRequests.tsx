"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CONFLICT_CASE_NOTE_LIMIT, type ConflictCaseReceipt, type ConflictCaseSummary } from "@/lib/conflict-cases";
import { sendJson } from "./schedule-actions";
import SchedulingCaseReport from "./SchedulingCaseReport";

export default function SchedulingRequests({ staff }: { staff: boolean }) {
  const [open, setOpen] = useState(staff);
  if (staff) return <section id="scheduling-requests" className="view-panel scheduling-requests" aria-labelledby="scheduling-requests-title">
    <h2 id="scheduling-requests-title">Scheduling requests</h2>
    <RequestsList staff/>
  </section>;
  return <details className="assistant-tools scheduling-requests-own" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Your scheduling requests</summary>
    {open && <RequestsList staff={false}/>}
  </details>;
}

function StaffActions({ item, onResolve }: { item: ConflictCaseSummary; onResolve: (note: string) => Promise<void> }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const params = new URLSearchParams({ caseRoom: item.room, caseDate: item.date });
  if (item.meetingId) params.set("caseMeeting", item.meetingId);
  return <div className="scheduling-case-staff-actions">
    <Link href={`/?${params}#schedule`} className="ui-button">{item.meetingId ? "Open conflict resolution" : "Check room in Calendar"}</Link>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      try { await onResolve(note); } finally { setBusy(false); }
    }}>
      <label className="scheduling-case-note">Staff resolution note <span>(optional)</span>
        <input className="ui-field" value={note} onChange={event => setNote(event.target.value)} maxLength={CONFLICT_CASE_NOTE_LIMIT} disabled={busy} />
      </label>
      <button type="submit" className="ui-button ui-button-primary" disabled={busy}>{busy ? "Saving…" : "Mark resolved"}</button>
    </form>
  </div>;
}

function RequestsList({ staff }: { staff: boolean }) {
  const [items, setItems] = useState<ConflictCaseSummary[] | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/conflicts/cases", { signal: controller.signal, cache: "no-store" });
        const payload = await response.json();
        if (!response.ok || !Array.isArray(payload.cases)) throw new Error(typeof payload.error === "string" ? payload.error : "Scheduling requests could not be loaded.");
        if (!controller.signal.aborted) setItems(payload.cases);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Scheduling requests could not be loaded.");
      }
    }
    void load();
    return () => controller.abort();
  }, [refresh]);

  const reload = () => { setError(""); setRefresh(value => value + 1); };
  async function resolve(item: ConflictCaseSummary, note: string) {
    setError("");
    const response = await sendJson<ConflictCaseReceipt>("/api/conflicts/cases", {
      id: item.id, status: "RESOLVED", ...(note.trim() ? { resolutionNote: note.trim() } : {}),
    }, "PATCH");
    if (!response.ok) { setError(response.error ?? "The request could not be updated."); return; }
    reload();
    setItems(current => current?.map(request => request.id === item.id ? { ...request, status: "RESOLVED", resolutionNote: note.trim() } : request) ?? null);
  }

  return <div className="scheduling-case-list">
    <button type="button" className="ui-button ui-button-subtle" onClick={reload}>Refresh requests</button>
    {error && <p role="alert" className="notice notice-error">{error}</p>}
    {items === null && !error && <p role="status" className="course-meta">Loading requests…</p>}
    {items?.length === 0 && <p className="course-meta">{staff ? "No scheduling requests yet." : "You haven’t sent a scheduling request yet."}</p>}
    {items?.map(item => <article key={item.id} className="scheduling-case-card" aria-label={item.report.subject}>
      <div className="scheduling-case-card-header">
        <p className="course-meta">{item.requestedBy && <>{item.requestedBy} · </>}<time dateTime={item.createdAt}>{item.createdAt.slice(0, 10)}</time></p>
        <span className="result-status">{item.status === "RESOLVED" ? "Resolved" : "Awaiting review"}</span>
      </div>
      <SchedulingCaseReport report={item.report}/>
      {item.resolutionNote && <p className="scheduling-case-status">{item.resolutionNote}</p>}
      {staff && item.status === "OPEN" && <StaffActions item={item} onResolve={note => resolve(item, note)}/>}
    </article>)}
  </div>;
}
