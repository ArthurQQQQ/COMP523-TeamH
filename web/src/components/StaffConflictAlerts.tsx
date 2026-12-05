"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConflictReview } from "@/lib/conflict-evidence";
import { ConflictResults } from "./AssistantEvidence";

export default function StaffConflictAlerts() {
  const [result, setResult] = useState<ConflictReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/planning/conflict-alerts", { cache: "no-store", signal: controller.signal });
      const payload = await response.json();
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Conflict alerts could not be refreshed.");
      if (!payload || typeof payload.generatedAt !== "string" || !Array.isArray(payload.items) || !payload.counts || ![payload.counts.overlap, payload.counts.possibleDuplicate, payload.counts.sourceDisagreement].every((count) => Number.isSafeInteger(count) && count >= 0)) throw new Error("Conflict alerts were incomplete. Refresh them before making a decision.");
      if (mounted.current && !controller.signal.aborted) setResult(payload);
    } catch (cause) { if (mounted.current && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Conflict alerts could not be refreshed."); }
    finally { if (mounted.current && !controller.signal.aborted) setBusy(false); }
  }, []);
  useEffect(() => {
    mounted.current = true;
    const poll = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = window.setInterval(poll, 60_000);
    return () => { mounted.current = false; request.current?.abort(); window.clearInterval(timer); };
  }, [refresh]);
  const count = result ? result.counts.overlap + result.counts.possibleDuplicate + result.counts.sourceDisagreement : null;
  return <details className="course-panel view-panel mb-5" onToggle={(event) => { if (event.currentTarget.open && !result && !busy) void refresh(); }}>
    <summary className="cursor-pointer text-base font-semibold">Scheduling alerts{count !== null ? ` · ${count} need review` : ""}</summary>
    <div className="mt-3 space-y-3" aria-label="Staff scheduling alerts">
      <p className="text-xs leading-5 text-[var(--secondary)]">In-app alerts from loaded records: overlaps, possible duplicates and source disagreements. Rechecked each minute while this page is visible. No email is sent. Review both sources before resolving a conflict in Calendar.</p>
      <div aria-live="polite">{result ? <p role="status" className="text-sm">{count === 0 ? "No flagged conflicts in loaded records." : `${count} scheduling alerts need review.`} Checked {new Date(result.generatedAt).toLocaleString()}.</p> : null}{error ? <p role="alert" className="notice notice-error">{error}</p> : null}</div>
      <button type="button" disabled={busy} onClick={() => void refresh()} className="ui-button">{busy ? "Checking alerts…" : "Refresh scheduling alerts"}</button>
      {result ? <ConflictResults result={result}/> : null}
      <a className="ui-button ui-button-subtle" href="#schedule">Open Calendar to resolve</a>
    </div>
  </details>;
}
