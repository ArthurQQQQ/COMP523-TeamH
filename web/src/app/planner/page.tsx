import Link from "next/link";
import { auth, devAdmin, isAdmin } from "@/auth";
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
  const [{ term: asked }, session, terms, rooms] = await Promise.all([
    searchParams,
    auth(),
    planTerms(),
    prisma.room.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, capacity: true, category: true } }),
  ]);
  const term = asked && terms.includes(asked) ? asked : (terms.at(-1) ?? null);
  const rows = term ? await loadPlanRows(term) : [];
  const canEdit = Boolean(devAdmin()) || isAdmin(session?.user?.email);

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

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Term Planner{term ? ` — ${termLabel(term)}` : ""}</h1>
          <p className="text-sm text-zinc-500">
            Plan sections here instead of in the planning sheet: every change is checked for room conflicts and capacity and compared with 25Live. Edit from the table or the week calendar.
          </p>
        </div>
        <Link href="/" className="rounded border px-3 py-1 text-sm hover:bg-zinc-50">
          ← Schedule
        </Link>
      </header>
      {!canEdit && <p className="rounded bg-zinc-100 px-3 py-2 text-sm text-zinc-700">View only. Sign in as an administrator to change the plan.</p>}
      <Planner terms={terms} term={term} rows={plannerRows} rooms={rooms} items={items} canEdit={canEdit} initialDate={initialDate} />
    </main>
  );
}
