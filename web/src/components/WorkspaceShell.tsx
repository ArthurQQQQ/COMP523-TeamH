"use client";

import { useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { shouldHandleWorkspaceClick, workbenchView, type WorkbenchView } from "@/lib/workbench-view";

const destinations: { view: WorkbenchView; label: string; hash: string; description: string }[] = [
  { view: "calendar", label: "Calendar", hash: "#schedule", description: "Room calendar" },
  { view: "semester", label: "Semester", hash: "#semester-planning", description: "Semester planning" },
  { view: "courses", label: "Courses", hash: "#courses", description: "Course list" },
  { view: "assistant", label: "Assistant", hash: "#assistant", description: "Scheduling assistant" },
];
function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => { window.removeEventListener("hashchange", onChange); window.removeEventListener("popstate", onChange); };
}
const currentView = () => workbenchView(window.location.hash);
const serverView = () => "calendar" as const;

function WorkspaceIcon({ kind }: { kind: WorkbenchView | "brand" }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "calendar" || kind === "brand" ? <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-12 4h2m3 0h2m-7 3h2"/></>
      : kind === "semester" ? <><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8m-8 5h3m3 0h2m-8 5h3m3 0h2"/></>
        : kind === "courses" ? <><path d="M4 4h6a3 3 0 0 1 3 3v14a4 4 0 0 0-4-3H4V4Zm16 0h-4a3 3 0 0 0-3 3v14a4 4 0 0 1 4-3h3V4Z"/></>
          : <><path d="M20 11a8 8 0 0 1-8 8H5l-3 3V11a9 9 0 0 1 18 0Z"/><path d="M7 10h8m-8 4h5"/></>}
  </svg>;
}

export default function WorkspaceShell({ calendar, semester, courses, assistant, account, sources, roomCount, courseCount, unassignedCount, demo }: {
  calendar: ReactNode; semester: ReactNode; courses: ReactNode; assistant: ReactNode; account: ReactNode; sources: ReactNode;
  roomCount: number; courseCount: number; unassignedCount: number; demo: boolean;
}) {
  const view = useSyncExternalStore(subscribe, currentView, serverView);
  const selected = destinations.find((item) => item.view === view)!;
  const navigate = (hash: string) => {
    if (window.location.hash !== hash) window.history.pushState(null, "", hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const follow = (event: MouseEvent<HTMLAnchorElement>, hash: string) => {
    if (!shouldHandleWorkspaceClick(event)) return;
    event.preventDefault();
    navigate(hash);
  };
  const navigation = <nav aria-label="Workspace navigation" className="workspace-navigation">{destinations.map((item) =>
    <a key={item.view} href={item.hash} aria-label={item.label} aria-current={view === item.view ? "page" : undefined} onClick={(event) => follow(event, item.hash)}>
      <WorkspaceIcon kind={item.view}/><span>{item.label}</span>{item.view === "courses" && unassignedCount > 0 ? <span className="nav-count">{unassignedCount}</span> : null}
    </a>)}</nav>;
  return <main className="planner-app">
    <a href="#task-content" className="skip-link" onClick={(event) => {
      if (!shouldHandleWorkspaceClick(event)) return;
      event.preventDefault();
      const target = document.getElementById("task-content");
      target?.focus();
      target?.scrollIntoView({ block: "start" });
    }}>Skip to workspace</a>
    <aside className="workspace-sidebar">
      <a className="workspace-brand" href="#schedule" onClick={(event) => follow(event, "#schedule")}><span className="brand-mark"><WorkspaceIcon kind="brand"/></span><span>ScheduleSync<span className="brand-subtitle">UNC Computer Science</span></span></a>
      <p className="sidebar-group-label">Workspace</p>
      {navigation}
      <div className="sidebar-note"><span className="sidebar-campus">UNC Chapel Hill</span><p>Brooks &amp; Sitterson</p><span>Computer Science · Room planning</span></div>
    </aside>
    <div className="workspace-main">
      <header className="workspace-topbar"><a className="mobile-brand" href="#schedule" onClick={(event) => follow(event, "#schedule")}><span className="brand-mark"><WorkspaceIcon kind="brand"/></span><strong>ScheduleSync</strong></a><span className="topbar-context">Computer Science<span aria-hidden="true"> / </span><span>{selected.label}</span></span><div className="workspace-account">{account}</div></header>
      <div className="mobile-navigation">{navigation}</div>
      <div className={`workspace-heading ${view === "assistant" ? "heading-assistant" : ""}`}><div><h1>{selected.description}</h1><p>{view === "calendar" ? `${roomCount} rooms across Brooks and Sitterson` : view === "semester" ? "Generate room proposals and compare different arrangements." : view === "courses" ? `${courseCount} course meetings in the loaded schedule` : "Find courses, understand conflicts, and plan rooms with evidence."}</p></div><span className={`data-mode ${demo ? "is-demo" : ""}`}><span aria-hidden="true"/>{demo ? "Demo data" : "Review source coverage"}</span></div>
      <section aria-label="Data sources" className="source-strip"><span className="source-summary">Full-semester coverage unverified</span>{sources}</section>
      <div className={`workspace-body active-${view}`} id="task-content" tabIndex={-1}>
        <div className="task-surface">
          <div hidden={view !== "calendar"} id="schedule">{calendar}</div>
          <div hidden={view !== "semester"} id="semester-planning">{semester}</div>
          <div hidden={view !== "courses"} id="courses">{courses}</div>
        </div>
        <aside aria-label="Agent workspace" id="assistant" className="assistant-dock">{assistant}</aside>
      </div>
      <footer className="workspace-footer"><span>ScheduleSync</span><span>Room proposals stay drafts until you review them.</span></footer>
    </div>
  </main>;
}
