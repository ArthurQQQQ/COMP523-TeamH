"use client";

import { useState, type FormEvent } from "react";
import type { CourseSearchResult, InstructorRecord, RoomRecord } from "@/lib/scheduling-records";
import type { TeachingHistoryResult } from "@/services/teaching-history";
import { CourseResults } from "./AssistantEvidence";
import PreferredTimeWindowsField from "./PreferredTimeWindowsField";
import StaffConflictAlerts from "./StaffConflictAlerts";

interface Records {
  instructors: InstructorRecord[];
  rooms: RoomRecord[];
  history: { id: string; instructorId: string; roomId: string; term: string; classNumber: string | null; courseLabel: string; preferenceSatisfied: boolean | null; courseCode?: string | null; courseTopic?: string | null; evidenceSource?: string | null; verified?: boolean; instructor: InstructorRecord; room: RoomRecord }[];
}
const split = (value: FormDataEntryValue | null) => String(value ?? "").split(",").map((v) => v.trim()).filter(Boolean);
const value = (data: FormData, name: string) => String(data.get(name) ?? "").trim();

export default function SchedulingRecords() {
  const [records, setRecords] = useState<Records | null>(null);
  const [profileId, setProfileId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [historyId, setHistoryId] = useState("");
  const [linkedCourseId, setLinkedCourseId] = useState("");
  const [linkedInstructorId, setLinkedInstructorId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [teachingHistory, setTeachingHistory] = useState<TeachingHistoryResult | null>(null);
  const [courses, setCourses] = useState<CourseSearchResult | null>(null);
  const profile = records?.instructors.find((p) => p.id === profileId);
  const room = records?.rooms.find((r) => r.id === roomId);
  const historical = records?.history.find((h) => h.id === historyId);
  async function load() {
    const response = await fetch("/api/planning/records", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Could not load records.");
    setRecords(data);
  }
  async function save(event: FormEvent<HTMLFormElement>, make: (data: FormData) => unknown) {
    event.preventDefault(); setBusy(true); setError(null); setNotice("");
    try {
      const body = make(new FormData(event.currentTarget));
      const response = await fetch("/api/planning/records", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not save the record.");
      await load();
      const change = body as { kind: string; instructorId?: string | null; courseId?: string };
      if (change.kind === "instructor") setProfileId(data.id);
      if (change.kind === "history") setHistoryId(data.id);
      if (change.kind === "link-instructor") setCourses((current) => current ? { ...current, courses: current.courses.map((course) => course.id === change.courseId ? { ...course, instructorId: change.instructorId ?? null, instructor: records?.instructors.find((p) => p.id === change.instructorId)?.name ?? null } : course) } : current);
      setNotice("Scheduling record saved.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save the record."); }
    finally { setBusy(false); }
  }
  return <><StaffConflictAlerts/><details className="course-panel view-panel mb-5" onToggle={(event) => {
    if (event.currentTarget.open && !records && !busy) { setBusy(true); void load().catch((e) => setError(e.message)).finally(() => setBusy(false)); }
  }}>
    <summary className="cursor-pointer text-base font-semibold">Instructor preferences, room records and history</summary>
    <p className="my-3 text-sm text-[var(--secondary)]">Maintain preferences and confirmed teaching evidence. Login dates do not establish UNC seniority.</p>
    {error && <p role="alert" className="notice notice-error">{error}</p>}
    {notice && <p role="status" className="notice">{notice}</p>}
    {busy && <p role="status">Loading or saving records…</p>}
    {records && <div className="scheduling-records space-y-6">
      <section className="space-y-3"><h3 className="font-semibold">Instructor preferences</h3>
        <div className="flex flex-wrap gap-2"><a className="ui-button" href="/api/planning/preferences-export?format=csv">Export all preferences CSV</a><a className="ui-button" href="/api/planning/preferences-export?format=json">Export all preferences JSON</a></div>
        <label className="block text-sm">Instructor to edit<select aria-label="Instructor to edit" className="ui-field ml-2" value={profileId} onChange={(e) => setProfileId(e.target.value)}><option value="">Create instructor</option>{records.instructors.map((p) => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
        <form key={`profile-${profileId}`} className="grid gap-3 text-sm sm:grid-cols-2" onSubmit={(e) => void save(e, (data) => ({ kind: "instructor", ...(profileId ? { id: profileId } : {}), name: value(data, "name"), email: value(data, "email") || null, preferredBuilding: value(data, "building") || null, preferredRoomIds: data.getAll("rooms"), preferredTimeWindows: JSON.parse(String(data.get("preferredTimeWindows") ?? "[]")), requiredFeatures: split(data.get("features")), notes: value(data, "notes") || null, uncStartDate: value(data, "uncStartDate") || null, affiliationSource: value(data, "affiliationSource") || null, confirmAffiliation: data.get("confirmAffiliation") === "on" }))}>
          <label>Name<input name="name" required maxLength={160} defaultValue={profile?.name} className="ui-field w-full"/></label>
          <label>Email<input type="email" name="email" defaultValue={profile?.email ?? ""} className="ui-field w-full"/></label>
          <label>Preferred building<input name="building" defaultValue={profile?.preferredBuilding ?? ""} placeholder="FB or SN" className="ui-field w-full"/></label>
          <label>Required features, comma separated<input name="features" defaultValue={profile?.requiredFeatures.join(", ")} placeholder="projector, accessible seating" className="ui-field w-full"/></label>
          <label>UNC start date<input type="date" name="uncStartDate" defaultValue={profile?.uncStartDate?.slice(0, 10) ?? ""} className="ui-field"/></label>
          <label>Affiliation evidence source<input name="affiliationSource" maxLength={500} defaultValue={profile?.affiliationSource ?? ""} placeholder="Department-confirmed record" className="ui-field"/></label>
          <label className="sm:col-span-2"><input type="checkbox" name="confirmAffiliation" defaultChecked={Boolean(profile?.affiliationConfirmedAt)}/> I confirm this UNC start date against the recorded source.</label>
          <fieldset className="sm:col-span-2"><legend>Acceptable preferred rooms</legend><div className="mt-2 flex flex-wrap gap-3">{records.rooms.map((r) => <label key={r.id}><input type="checkbox" name="rooms" value={r.id} defaultChecked={profile?.preferredRoomIds.includes(r.id)}/> {r.name}</label>)}</div></fieldset>
          <label className="sm:col-span-2">Preference notes (editable by linked faculty)<textarea name="notes" rows={2} maxLength={2000} defaultValue={profile?.notes ?? ""} className="ui-field w-full"/></label>
          <PreferredTimeWindowsField initialWindows={profile?.preferredTimeWindows}/>
          <button disabled={busy} className="ui-button ui-button-primary">Save instructor</button>
        </form>
        <ul className="space-y-1 text-xs">{records.instructors.map((p) => <li key={p.id} className="break-all">{p.name} · Instructor ID <code>{p.id}</code></li>)}</ul>
      </section>
      <section className="space-y-3"><h3 className="font-semibold">Room metadata</h3>
        <select aria-label="Room to edit" value={roomId} onChange={(e) => setRoomId(e.target.value)} className="ui-field"><option value="">Choose a room</option>{records.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        {room && <p className="break-all text-xs text-[#617583]">Room ID for planning CSV: <code>{room.id}</code></p>}
        {room && <form key={room.id} className="grid gap-3 text-sm sm:grid-cols-2" onSubmit={(e) => void save(e, (data) => ({ kind: "room", id: room.id, capacity: Number(value(data, "capacity")), building: value(data, "building") || null, location: value(data, "location") || null, features: split(data.get("features")) }))}>
          <label>Recorded seats<input name="capacity" type="number" required min={0} max={10000} defaultValue={room.capacity} className="ui-field w-full"/></label>
          <label>Building<input name="building" defaultValue={room.building ?? ""} className="ui-field w-full"/></label>
          <label>Location and travel notes<input name="location" maxLength={500} defaultValue={room.location ?? ""} className="ui-field w-full"/></label>
          <label>Confirmed features, comma separated<input name="features" defaultValue={room.features.join(", ")} className="ui-field w-full"/></label>
          <button disabled={busy} className="ui-button">Save room</button>
        </form>}
      </section>
      <section className="space-y-3"><h3 className="font-semibold">Who has taught this course?</h3>
        <form className="grid gap-3 text-sm sm:grid-cols-3" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); setError(null); setTeachingHistory(null); const query = new URLSearchParams({ courseCode: value(data, "courseCode"), term: value(data, "term"), ...(value(data, "topic") ? { topic: value(data, "topic") } : {}) }); void fetch(`/api/planning/teaching-history?${query}`, { cache: "no-store" }).then(async (response) => { const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "Teaching history could not be loaded."); setTeachingHistory(result); }).catch((cause) => setError(cause.message)).finally(() => setBusy(false)); }}>
          <label>Course code<input aria-label="Teaching history course code" name="courseCode" required placeholder="COMP 211" maxLength={40} className="ui-field"/></label>
          <label>Target term<input aria-label="Teaching history target term" name="term" required pattern="[0-9]{4}(SP|SU|FA)" placeholder="2027SP" className="ui-field"/></label>
          <label>Exact special topic<input aria-label="Teaching history topic" name="topic" maxLength={200} placeholder="Required for COMP 79 / 590 / 790" className="ui-field"/></label>
          <button disabled={busy} className="ui-button">Look up teaching history</button>
        </form>
        {teachingHistory && <div aria-label="Teaching history results" className="space-y-3"><p className="text-sm font-semibold">{teachingHistory.courseCode}{teachingHistory.topic ? ` · ${teachingHistory.topic}` : ""} · Before {teachingHistory.term}</p>{teachingHistory.truncated && <p className="notice notice-warning">Incomplete lookup. Review the complete history before setting priority.</p>}{!teachingHistory.instructors.length && <p className="text-sm text-[var(--secondary)]">No verified match in recorded data. This does not establish that an instructor is new.</p>}<ul className="space-y-3">{teachingHistory.instructors.map((item) => <li key={item.id} className="text-sm"><strong>{item.name}</strong><p className="text-[var(--secondary)]">{item.experience.courseExperience.status === "returning" ? `Verified prior terms: ${item.experience.courseExperience.priorTerms.join(", ")} · ${item.priorRoomNames.join(", ") || "Room unavailable"}` : "Evidence incomplete or unconfirmed"}</p><p className="text-xs text-[var(--secondary)]">{item.experience.affiliation.status === "recorded" ? `UNC start: ${item.experience.affiliation.startedOn} · ${item.experience.affiliation.source}` : "UNC start date unconfirmed"}</p></li>)}</ul><p className="text-xs text-[var(--secondary)]">As of {teachingHistory.asOf}. Prior terms and exact course/topic matches only. Login dates do not determine seniority.</p></div>}
      </section>
      <section className="space-y-3"><h3 className="font-semibold">Recorded assignment history</h3>
        <div className="flex flex-wrap gap-2"><a className="ui-button" href="/api/planning/history-export?format=csv">Export teaching history CSV</a><a className="ui-button" href="/api/planning/history-export?format=json">Export teaching history JSON</a></div>
        <label className="block text-sm">Historical assignment<select aria-label="Historical assignment to edit" className="ui-field" value={historyId} onChange={(event) => setHistoryId(event.target.value)}><option value="">Record assignment</option>{records.history.map((h) => <option key={h.id} value={h.id}>{h.term} {h.instructor.name}: {h.courseLabel}</option>)}</select></label>
        <p className="text-xs text-[#617583]">Showing the latest 200 assignments. Export includes all recorded history. Saving the same instructor, term and Class Number updates that fact. Without a Class Number, the course or topic identifies the assignment.</p>
        <form key={`history-${historyId}`} className="grid gap-3 text-sm sm:grid-cols-2" onSubmit={(e) => void save(e, (data) => ({ kind: "history", ...(historyId ? { id: historyId } : {}), instructorId: value(data, "instructor"), roomId: value(data, "room"), term: value(data, "term"), classNumber: value(data, "classNumber") || null, courseLabel: value(data, "course"), preferenceSatisfied: value(data, "satisfied") === "unknown" ? null : value(data, "satisfied") === "yes", courseCode: value(data, "courseCode") || null, courseTopic: value(data, "courseTopic") || null, evidenceSource: value(data, "evidenceSource") || null, verified: data.get("verified") === "on" }))}>
          <label>Instructor<select aria-label="Historical instructor" required name="instructor" defaultValue={historical?.instructorId ?? ""} className="ui-field w-full"><option value="">Choose instructor</option>{records.instructors.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Room<select aria-label="Historical room" required name="room" defaultValue={historical?.roomId ?? ""} className="ui-field w-full"><option value="">Choose room</option>{records.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label>Term<input name="term" required pattern="[0-9]{4}(SP|SU|FA)" placeholder="2026FA…" defaultValue={historical?.term ?? ""} className="ui-field w-full"/></label>
          <label>Class Number<input name="classNumber" inputMode="numeric" pattern="[0-9]{1,10}" defaultValue={historical?.classNumber ?? ""} className="ui-field w-full"/></label>
          <label>Course or topic<input name="course" required maxLength={160} defaultValue={historical?.courseLabel ?? ""} className="ui-field w-full"/></label>
          <label>Historical course code<input name="courseCode" maxLength={160} defaultValue={historical?.courseCode ?? ""} placeholder="COMP 211" className="ui-field"/></label>
          <label>Exact special topic<input name="courseTopic" maxLength={160} defaultValue={historical?.courseTopic ?? ""} placeholder="Required to match a special-topic course" className="ui-field"/></label>
          <label>Teaching evidence source<input name="evidenceSource" maxLength={500} defaultValue={historical?.evidenceSource ?? ""} className="ui-field"/></label>
          <label className="sm:col-span-2"><input name="verified" type="checkbox" defaultChecked={historical?.verified ?? false}/> Confirmed teaching record (course code and source required)</label>
          <label>Preference satisfied<select name="satisfied" defaultValue={historical?.preferenceSatisfied === undefined || historical.preferenceSatisfied === null ? "unknown" : historical.preferenceSatisfied ? "yes" : "no"} className="ui-field w-full"><option value="unknown">Unrecorded</option><option value="yes">Yes</option><option value="no">No</option></select></label>
          <button disabled={busy} className="ui-button">{historyId ? "Save historical assignment" : "Record historical assignment"}</button>
        </form>
        <ul className="max-h-48 space-y-2 overflow-y-auto text-xs">{records.history.map((h) => <li key={h.id}>{h.term} · {h.instructor.name} · {h.courseLabel} · {h.room.name} · Preference {h.preferenceSatisfied === null ? "unrecorded" : h.preferenceSatisfied ? "met" : "missed"} · {h.verified ? "Verified teaching" : "Teaching evidence unconfirmed"}</li>)}</ul>
      </section>
      <section className="space-y-3"><h3 className="font-semibold">Find and link a course instructor</h3>
        <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); setError(null); void fetch("/api/planning/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "search", message: value(data, "query"), ...(value(data, "term") ? { term: value(data, "term") } : {}) }) }).then(async (r) => { const payload = await r.json(); if (!r.ok) throw new Error(payload.error); const found = payload.courses as CourseSearchResult; setCourses(found); setLinkedCourseId(found.courses[0]?.id ?? ""); setLinkedInstructorId(found.courses[0]?.instructorId ?? ""); }).catch((e) => setError(e.message)).finally(() => setBusy(false)); }}>
          <input aria-label="Course identity query" name="query" required maxLength={200} placeholder="Class Number, code or topic" className="ui-field"/>
          <input aria-label="Search term" name="term" pattern="[0-9]{4}(SP|SU|FA)" placeholder="Term (optional)" className="ui-field"/>
          <button disabled={busy} className="ui-button">Search stored courses</button>
        </form>
        {courses && <><CourseResults result={courses}/><form className="flex flex-wrap gap-2" onSubmit={(e) => void save(e, (data) => ({ kind: "link-instructor", courseId: value(data, "courseId"), instructorId: value(data, "instructorId") || null }))}>
          <select aria-label="Course to link" name="courseId" required value={linkedCourseId} onChange={(event) => { setLinkedCourseId(event.target.value); setLinkedInstructorId(courses.courses.find((c) => c.id === event.target.value)?.instructorId ?? ""); }} className="ui-field">{courses.courses.map((c) => <option key={c.id} value={c.id}>{c.term} {c.code}.{c.section} ({c.classNumber ?? "no Class Number"})</option>)}</select>
          <select aria-label="Linked instructor" name="instructorId" value={linkedInstructorId} onChange={(event) => setLinkedInstructorId(event.target.value)} className="ui-field"><option value="">Unlink instructor</option>{records.instructors.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <button disabled={busy || courses.courses.length === 0} className="ui-button">Save course instructor</button>
        </form></>}
      </section>
    </div>}
  </details></>;
}
