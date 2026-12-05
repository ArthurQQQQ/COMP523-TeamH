"use client";

import { useEffect, useRef, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { shouldHandleWorkspaceClick, workbenchView, type WorkbenchView } from "@/lib/workbench-view";

const destinations: { view: WorkbenchView; label: string; hash: string; description: string }[] = [
  { view: "calendar", label: "Calendar", hash: "#schedule", description: "Room calendar" },
  { view: "assistant", label: "Assistant", hash: "#assistant", description: "Scheduling assistant" },
  { view: "semester", label: "Plan", hash: "#semester-planning", description: "Semester planning" },
  { view: "courses", label: "Courses", hash: "#courses", description: "Courses & data" },
];
function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => { window.removeEventListener("hashchange", onChange); window.removeEventListener("popstate", onChange); };
}
const currentView = () => workbenchView(window.location.hash);
const serverView = () => "calendar" as const;
function closeMenus(workspace: HTMLElement | null) {
  workspace?.querySelectorAll<HTMLDetailsElement>(".workspace-more[open]").forEach(menu => { menu.open = false; });
}

function WorkspaceIcon({ kind }: { kind: WorkbenchView | "brand" | "more" }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "calendar" || kind === "brand" ? <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-12 4h2m3 0h2m-7 3h2"/></>
      : kind === "semester" ? <><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8m-8 5h3m3 0h2m-8 5h3m3 0h2"/></>
        : kind === "more" ? <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>
          : <><path d="M20 11a8 8 0 0 1-8 8H5l-3 3V11a9 9 0 0 1 18 0Z"/><path d="M7 10h8m-8 4h5"/></>}
  </svg>;
}

export default function WorkspaceShell({ calendar, semester, courses, assistant, account, sources, roomCount, courseCount, demo, canPlan = true, canUseAgent = true, role }: {
  calendar: ReactNode; semester: ReactNode; courses: ReactNode; assistant: ReactNode; account: ReactNode; sources: ReactNode;
  roomCount: number; courseCount: number; unassignedCount: number; demo: boolean;
  canPlan?: boolean; canUseAgent?: boolean; role?: string;
}) {
  const requestedView = useSyncExternalStore(subscribe, currentView, serverView);
  const canUseAccount = role !== "VIEWER";
  const restricted = (requestedView === "semester" && !canPlan) || (requestedView === "assistant" && !canUseAgent) || (requestedView === "courses" && !canUseAccount);
  const view = restricted ? "calendar" : requestedView;
  const accountTitle = role === "FACULTY" ? "My account" : role ? "Administration" : "Courses & data";
  const workspace = useRef<HTMLElement>(null);
  useEffect(() => { closeMenus(workspace.current); }, [view]);
  const selected = destinations.find((item) => item.view === view)!;
  const navigate = (hash: string) => {
    if (window.location.hash !== hash) window.history.pushState(null, "", hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const follow = (event: MouseEvent<HTMLAnchorElement>, hash: string) => {
    if (!shouldHandleWorkspaceClick(event)) return;
    event.preventDefault();
    closeMenus(workspace.current);
    navigate(hash);
  };
  const navigation = <nav aria-label="Workspace navigation" className="workspace-navigation">
    {destinations.filter(item => item.view !== "courses" && (item.view !== "semester" || canPlan) && (item.view !== "assistant" || canUseAgent)).map(item => <a key={item.view} href={item.hash} aria-label={item.label} aria-current={view === item.view ? "page" : undefined} onClick={event => follow(event, item.hash)}><WorkspaceIcon kind={item.view}/><span>{item.label}</span></a>)}
    {canUseAccount && <details className="workspace-more" onKeyDown={event => {
      if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); }
    }}>
      <summary aria-current={view === "courses" ? "page" : undefined}><WorkspaceIcon kind="more"/><span>More</span></summary>
      <div className="workspace-more-menu">
        <a href="#courses" aria-label="Courses" onClick={event => follow(event, "#courses")}>{accountTitle}</a>
        <p>{canPlan ? "Annual CSV, preferences, history & access" : "Your preferences and room observations"}</p>
        <span className="data-mode">{demo ? "Demo data" : "Review source coverage"}</span>
        {view === "assistant" && <div className="workspace-source-menu">{sources}</div>}
      </div>
    </details>}
  </nav>;
  return <main ref={workspace} className="planner-app">
    <a href="#task-content" className="skip-link" onClick={event => {
      if (!shouldHandleWorkspaceClick(event)) return;
      event.preventDefault();
      const target = document.getElementById("task-content");
      target?.focus(); target?.scrollIntoView({ block: "start" });
    }}>Skip to workspace</a>
    <div className="workspace-main">
      <header className="workspace-topbar">
        <a className="workspace-brand" href="#schedule" onClick={event => follow(event, "#schedule")}><span className="brand-mark"><WorkspaceIcon kind="brand"/></span><strong>ScheduleSync</strong></a>
        <div className="desktop-navigation">{navigation}</div>
        <div className="workspace-account">{account}</div>
      </header>
      <div className="mobile-navigation">{navigation}</div>
      {view !== "assistant" && <>
        <div className="workspace-heading"><div><h1 aria-label={selected.description}>{view === "courses" ? accountTitle : selected.description}</h1><p>{view === "calendar" ? `${roomCount} rooms across Brooks and Sitterson` : view === "semester" ? "Compare room proposals." : canPlan ? `${courseCount} course meetings` : "Your teaching preferences and room feedback."}</p></div><span className={`data-mode ${demo ? "is-demo" : ""}`}>{demo ? "Demo data" : "Review source coverage"}</span></div>
        <section aria-label="Data sources" className="source-strip"><span className="source-summary">Full-semester coverage unverified</span>{sources}</section>
      </>}
      {restricted && <p role="status" className="notice notice-warning">This page is restricted to a different workspace role. Your calendar remains available.</p>}
      <div className={`workspace-body active-${view}`} id="task-content" tabIndex={-1}>
        <div className="task-surface">
          <div hidden={view !== "calendar"} id="schedule">{calendar}</div>
          {canPlan && <div hidden={view !== "semester"} id="semester-planning">{semester}</div>}
          {canUseAccount && <div hidden={view !== "courses"} id="courses">{courses}</div>}
        </div>
        {canUseAgent && <aside aria-label="Agent workspace" id="assistant" className="assistant-dock">{assistant}</aside>}
      </div>
    </div>
  </main>;
}
