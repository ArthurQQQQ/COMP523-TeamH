"use client";

import { useState } from "react";
import type { WorkspaceRole } from "@/services/workspace-access";

async function changeSession(account?: "faculty" | "admin" | "student") {
  const response = await fetch("/api/demo/session", { method: account ? "POST" : "DELETE", headers: { "Content-Type": "application/json" }, ...(account ? { body: JSON.stringify({ account }) } : {}) });
  if (!response.ok) throw new Error("The demo account could not be changed. Please try again.");
  window.location.assign(account ? "/" : "/demo");
}

export function DemoAccountPicker() {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function choose(account: "faculty" | "admin" | "student") {
    setBusy(true); setError("");
    try { await changeSession(account); } catch (error) { setError(error instanceof Error ? error.message : "Please try again."); setBusy(false); }
  }
  return <main className="workspace-sign-in"><section className="view-panel" aria-label="Demo account selection">
    <p className="sign-in-brand">ScheduleSync</p><h1>Choose a demo account</h1>
    <p>Choose an account to explore its scheduling permissions.</p>
    <div className="sign-in-actions">
      <button className="ui-button" disabled={busy} onClick={() => void choose("student")}>Continue as demo student</button>
      <p>Submit a room request and track its review.</p>
      <button className="ui-button ui-button-primary" disabled={busy} onClick={() => void choose("faculty")}>Continue as demo faculty</button>
      <p>Calendar, Assistant, your reservations and preferences.</p>
      <button className="ui-button" disabled={busy} onClick={() => void choose("admin")}>Continue as demo administrator</button>
      <p>Scheduling, annual data, room records and account access.</p>
    </div>
    {error && <p role="alert" className="notice notice-error">{error}</p>}
    <p className="evidence-note">Fictional local accounts and demo data. University ONYEN sign-in requires UNC SSO registration.</p>
  </section></main>;
}

export function DemoAccountMenu({ role, email }: { role: WorkspaceRole; email: string }) {
  const [error, setError] = useState("");
  const label = role === "ADMIN" ? "Administrator" : role === "FACULTY" ? "Faculty" : role === "SCHEDULER" ? "Scheduler" : email === "student@localhost.invalid" ? "Student" : "Viewer";
  return <details className="workspace-more demo-account-menu" onKeyDown={(event) => {
    if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); }
  }}>
    <summary>{label} · Demo</summary><div className="workspace-more-menu">
      <p>{email}</p><a href="/demo" className="ui-button ui-button-subtle">Switch demo account</a>
      <button className="ui-button ui-button-subtle" onClick={() => { void changeSession().catch(() => setError("Sign-out failed. Please try again.")); }}>Sign out</button>
      {error && <p role="alert">{error}</p>}
    </div>
  </details>;
}
