"use client";

import { useId, useRef, useState } from "react";
import { CONFLICT_CASE_NOTE_LIMIT, type ConflictCasePreview, type ConflictCaseReceipt, type ConflictCaseSubject } from "@/lib/conflict-cases";
import { sendJson } from "./schedule-actions";
import SchedulingCaseReport from "./SchedulingCaseReport";

export default function SchedulingCaseDraft({ subject }: {
  subject: ConflictCaseSubject;
}) {
  const heading = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const previewButton = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState<{ preview: ConflictCasePreview; subject: ConflictCaseSubject; key: string }>();
  const [receipt, setReceipt] = useState<ConflictCaseReceipt>();
  const [error, setError] = useState<string>();

  async function preview(next: ConflictCaseSubject = subject) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const response = await sendJson<ConflictCasePreview>("/api/conflicts/cases", { mode: "preview", subject: next });
      if (!response.ok || !response.data?.report || !response.data.previewToken) { setError(response.error ?? "The report could not be prepared. Try again."); return; }
      setDraft({ preview: response.data, subject: next, key: crypto.randomUUID() });
      requestAnimationFrame(() => title.current?.focus());
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  async function submit() {
    if (!draft || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const response = await sendJson<ConflictCaseReceipt>("/api/conflicts/cases", {
        mode: "submit", subject: draft.subject, submissionKey: draft.key, previewToken: draft.preview.previewToken,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      if (!response.ok || !response.data?.report) { setError(response.error ?? "The request could not be sent. Try again."); return; }
      setReceipt(response.data);
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  function changeOutcome(requestedOutcome: "ALTERNATIVES" | "VERIFY") {
    if (draft?.subject.kind === "room") void preview({ ...draft.subject, requestedOutcome });
  }

  if (receipt) return <div className="scheduling-case-draft">
    <p role="status" className="scheduling-case-status">{receipt.status === "RESOLVED" ? "Scheduling staff resolved this request." : "Request sent to scheduling staff."}</p>
    <details className="evidence-details"><summary>View sent report</summary><SchedulingCaseReport report={receipt.report}/></details>
  </div>;

  return <div className="scheduling-case-draft">
    {!draft ? <button ref={previewButton} type="button" className="ui-button" disabled={busy} onClick={() => void preview()}>{busy ? "Preparing report…" : "Preview report"}</button> :
      <section aria-labelledby={heading} className="scheduling-case-preview">
        <h5 id={heading} ref={title} tabIndex={-1}>Report for scheduling staff</h5>
        <SchedulingCaseReport report={draft.preview.report}/>
        {draft.preview.canSuggestAlternatives && draft.subject.kind === "room" && <fieldset disabled={busy} className="scheduling-case-outcomes">
          <legend>Requested outcome</legend>
          <div className="scheduling-case-actions">
            <label><input type="radio" name={heading} checked={draft.subject.requestedOutcome === "ALTERNATIVES"} onChange={() => changeOutcome("ALTERNATIVES")}/> Find another room at this time</label>
            <label><input type="radio" name={heading} checked={draft.subject.requestedOutcome === "VERIFY"} onChange={() => changeOutcome("VERIFY")}/> Verify the room and time</label>
          </div>
        </fieldset>}
        <label className="scheduling-case-note">Note for staff <span>(optional)</span>
          <input className="ui-field" value={note} maxLength={CONFLICT_CASE_NOTE_LIMIT} disabled={busy} onChange={event => setNote(event.target.value)} placeholder="E.g. Must have a projector"/>
        </label>
        <p className="course-meta">Staff receives this report and your email.</p>
        <div className="scheduling-case-actions">
          <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={() => void submit()}>{busy ? "Working…" : "Send to scheduling staff"}</button>
          <button type="button" className="ui-button ui-button-subtle" disabled={busy} onClick={() => {
            setDraft(undefined); setError(undefined); requestAnimationFrame(() => previewButton.current?.focus());
          }}>Close preview</button>
        </div>
      </section>}
    {error && <div className="notice notice-error"><p role="alert">{error}</p>{draft && <button type="button" className="ui-button ui-button-subtle" disabled={busy} onClick={() => void preview(draft.subject)}>Refresh report</button>}</div>}
  </div>;
}
