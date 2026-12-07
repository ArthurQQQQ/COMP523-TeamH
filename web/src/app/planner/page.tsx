import Link from "next/link";
import { requireWorkspaceAccess } from "@/auth";
import { connectedPlanInputEnabled } from "@/integrations/google-sheets";
import { redirect } from "next/navigation";
import AgentAssistant from "@/components/AgentAssistant";
import SchedulingRequests from "@/components/SchedulingRequests";
import Planner, { type PlannerRow } from "@/components/Planner";
import type { CalendarItem } from "@/components/ScheduleCalendar";
import { prisma } from "@/lib/prisma";
import { PLAN_STATUS_LABEL, REGISTRAR_ASSIGNS, shortSection, termLabel } from "@/lib/plan";
import { formatDays, formatTimeRange } from "@/lib/scheduling";
import { loadPlanRows } from "@/services/plan-rows";
import { planTerms } from "@/services/planner";

export const dynamic = "force-dynamic";

/** The department's term plan: where next term's sections go, checked as they are edited. */
export default async function PlannerPage({ searchParams }: { searchParams: Promise<{ term?: string }> }) {
  // Gate the page before any course, room or plan query. API writes recheck the current grant.
  const access = await requireWorkspaceAccess();
  if (!access) redirect("/");
  const canEdit = access.role === "ADMIN" || access.role === "SCHEDULER";
  const canUseAgent = canEdit || access.role === "FACULTY";
  const [{ term: asked }, terms, rooms] = await Promise.all([
    searchParams,
    planTerms(),
    prisma.room.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, capacity: true, category: true } }),
  ]);
  const term = asked && terms.includes(asked) ? asked : (terms.at(-1) ?? null);
  const rows = term ? await loadPlanRows(term) : [];

  const plannerRows: PlannerRow[] = rows.map((r) => ({
    id: r.id,
    term: r.term,
    code: r.code,
    section: r.section,
    title: r.title,
    instructor: r.instructor,
    enrollment: r.enrollment,
    roomId: r.roomId,
    campusRoom: r.campusRoom,
    capacity: r.capacity,
    planned: r.planned,
    status: r.status,
    note: r.note,
    requestedAt: r.requestedAt,
    live: r.live,
    differences: r.differences,
    planOnly: r.planOnly,
    problems: r.problems,
    problem: r.problem,
  }));

  const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const exclusive = (iso: string) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
  const items: CalendarItem[] = rows.map((r) => ({
    id: r.id,
    // Like the department's own calendar: "COMP 455-1 / Instructor A".
    label: `${r.code}-${shortSection(r.section)}${r.instructor ? ` / ${r.instructor}` : ""}`,
    roomName: r.planned.roomName,
    days: r.planned.days,
    meetingDates: r.meetingDates,
    excludedDates: r.excludedDates,
    startMinute: r.planned.startMinute,
    endMinute: r.planned.endMinute,
    startRecur: r.planned.startDate,
    endRecur: exclusive(r.planned.endDate),
    kind: "course",
    hasProblem: r.problems.length > 0,
    problem: r.problem,
    details: {
      title: `${r.code}-${r.section} ${r.title}`,
      kindLabel: `Planned course · ${PLAN_STATUS_LABEL[r.status]}`,
      rows: [
        { label: "When", value: `${formatDays(r.planned.days)} ${formatTimeRange(r.planned.startMinute, r.planned.endMinute)}` },
        { label: "Dates", value: `${day(r.planned.startDate)} – ${day(r.planned.endDate)}` },
        { label: "Room", value: r.planned.roomName ? `${r.planned.roomName}${r.capacity != null ? ` (${r.capacity} seats)` : r.campusRoom ? " (campus room)" : ""}` : REGISTRAR_ASSIGNS },
        { label: "Cap", value: String(r.enrollment) },
        { label: "Instructor", value: r.instructor ?? "—" },
        { label: "25Live", value: !r.live ? "Not in 25Live yet" : r.differences.length ? r.differences.map((d) => `${d.field}: ${d.live} → ${d.planned}`).join("; ") : "Matches" },
        ...(r.note ? [{ label: "Note", value: r.note }] : []),
      ],
      problems: r.problems,
      description: null,
      link: null,
    },
    edit: { title: r.title, description: null, roomId: r.roomId, source: r.source, seriesKey: r.id, enrollment: r.enrollment },
  }));

  // Open the calendar on this week during the term, otherwise on its first week.
  const today = new Date().toISOString().slice(0, 10);
  const first = rows.map((r) => r.planned.startDate).sort()[0];
  const last = rows.map((r) => r.planned.endDate).sort().at(-1);
  const initialDate = first && last && first <= today && today <= last ? undefined : first;
  const starterRow = rows.find(row => row.problem === "conflict") ?? rows[0];
  const starterCourse = starterRow ? {
    code: starterRow.code, section: starterRow.section, term: starterRow.term, hasConflict: starterRow.problem === "conflict",
  } : undefined;
  const starterPlanTerm = rows.length > 0 && rows.length <= 100 ? term ?? undefined : undefined;

  return (
    <main className="planner-app term-planner-app">
      <div className="workspace-main">
        <header className="workspace-topbar">
          <Link href="/" className="workspace-brand"><strong>ScheduleSync</strong></Link>
          <nav aria-label="Planner navigation" className="workspace-navigation">
            <Link href="/">Calendar</Link>
            <Link href="/planner" aria-current="page">Term planner</Link>
            {canUseAgent && <a href="#term-planner-agent">Assistant</a>}
            {canEdit && <a href="#scheduling-requests">Requests</a>}
          </nav>
          <span className="workspace-account">{access.role === "SCHEDULER" ? "Scheduler" : access.role === "FACULTY" ? "Faculty" : access.role === "ADMIN" ? "Administrator" : "Viewer"}</span>
        </header>
        <div className="workspace-heading">
          <div><h1>Term planner{term ? ` — ${termLabel(term)}` : ""}</h1><p>Edit sections, compare 25Live and review room conflicts.</p></div>
        </div>
        {!canEdit && <p className="notice notice-warning">View only. Scheduling staff can change this plan.</p>}
        <div className="term-planner-workspace">
          <section className="term-planner-content" aria-label="Term planning workspace">
            <Planner terms={terms} term={term} rows={plannerRows} rooms={rooms} items={items} canEdit={canEdit}
              connectedSheet={canEdit && connectedPlanInputEnabled()} initialDate={initialDate} />
            {canEdit && <SchedulingRequests staff/>}
          </section>
          {canUseAgent && <aside id="term-planner-agent" className="term-planner-assistant" aria-label="Agent workspace">
            <AgentAssistant key={term ?? "no-term"} canEdit={canEdit} canUseAgent={canUseAgent} canPlan={canEdit} canRequestReview={access.role === "FACULTY"}
              contextTerm={term ?? undefined} starterCourse={starterCourse} starterPlanTerm={starterPlanTerm}/>
          </aside>}
        </div>
      </div>
    </main>
  );
}
