"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import PreferredTimeWindowsField from "./PreferredTimeWindowsField";

interface Profile {
  id: string; name: string; email: string | null;
  preferredRoomIds: string[]; preferredBuilding: string | null; requiredFeatures: string[]; notes: string | null;
  preferredTimeWindows?: unknown;
  uncStartDate: string | null; affiliationSource: string | null; affiliationConfirmedAt: string | null;
}
interface Account {
  email: string; role: string; unit: { name: string; school: string | null } | null;
  instructor: Profile | null;
  rooms: { id: string; name: string }[];
  history: { id: string; term: string; courseCode: string | null; courseTopic: string | null; courseLabel: string; room: { name: string }; verified: boolean; evidenceSource: string | null }[];
  note: string;
}
const formText = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
function apiError(payload: unknown, fallback: string) {
  return payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string" ? payload.error.slice(0, 500) : fallback;
}
function isAccount(payload: unknown): payload is Account {
  if (!payload || typeof payload !== "object") return false;
  const account = payload as Partial<Account>;
  if (typeof account.email !== "string" || typeof account.role !== "string" || !Array.isArray(account.rooms) || !account.rooms.every((room) => typeof room.id === "string" && typeof room.name === "string") || !Array.isArray(account.history)) return false;
  return account.instructor === null || Boolean(account.instructor && typeof account.instructor.id === "string" && typeof account.instructor.name === "string" && Array.isArray(account.instructor.preferredRoomIds) && Array.isArray(account.instructor.requiredFeatures));
}
function calendarDate(value: string | null) {
  if (!value) return "Not confirmed";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not confirmed" : date.toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
}

export default function FacultyAccountPanel() {
  const [account, setAccount] = useState<Account | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [formRevision, setFormRevision] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort(); }; }, []);

  async function read() {
    controller.current?.abort();
    const request = new AbortController(); controller.current = request;
    const response = await fetch("/api/account", { cache: "no-store", signal: request.signal });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new Error(apiError(payload, "Your teaching profile could not be loaded."));
    if (!isAccount(payload)) throw new Error("Your teaching profile was incomplete. Please reload it.");
    if (mounted.current && !request.signal.aborted) setAccount(payload);
  }
  async function load() {
    const current = ++revision.current;
    setBusy(true); setError(null);
    try { await read(); }
    catch (cause) { if (mounted.current && current === revision.current) setError(cause instanceof Error ? cause.message : "Your profile could not be loaded."); }
    finally { if (mounted.current && current === revision.current) setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    // The server selects the signed-in instructor. No identity, role or verified history is submitted.
    const body = {
      preferredRoomIds: data.getAll("rooms").map(String), preferredBuilding: formText(data, "building") || null,
      preferredTimeWindows: JSON.parse(String(data.get("preferredTimeWindows") ?? "[]")),
      requiredFeatures: formText(data, "features").split(",").map((value) => value.trim()).filter(Boolean), notes: formText(data, "notes") || null,
    };
    setBusy(true); setError(null); setNotice("");
    try {
      const response = await fetch("/api/account", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(apiError(payload, "Your preferences could not be saved."));
      await read();
      if (mounted.current) { setFormRevision((value) => value + 1); setNotice("Your teaching preferences were saved."); }
    } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : "Your preferences could not be saved."); }
    finally { if (mounted.current) setBusy(false); }
  }

  const profile = account?.instructor;
  const confirmedStart = profile?.uncStartDate && profile.affiliationSource && profile.affiliationConfirmedAt;
  return <details className="course-panel view-panel mb-5" onToggle={(event) => { if (event.currentTarget.open && !account && !busy) void load(); }}>
    <summary className="cursor-pointer text-base font-semibold">My teaching profile</summary>
    {error && <div className="notice notice-error"><p role="alert">{error}</p><button type="button" disabled={busy} onClick={() => void load()} className="ui-button mt-2">Reload my profile</button></div>}
    {busy && <p role="status" className="my-3 text-sm text-[var(--secondary)]">Loading or saving your profile…</p>}
    {notice && <p role="status" className="notice text-[var(--success)]">{notice}</p>}
    {account && <div className="space-y-5 pb-1">
      <div className="mt-3 space-y-1 text-sm"><p className="break-words font-semibold">{account.email}</p><p className="text-[var(--secondary)]">{account.unit ? `${account.unit.name}${account.unit.school ? ` · ${account.unit.school}` : ""}` : "Department not assigned"}</p></div>
      {!profile ? <p className="notice notice-warning">Ask an administrator to link your verified account to your instructor profile. You cannot select or claim another instructor here.</p> : <>
        <div className="border-t border-[var(--rule)] pt-4 text-sm"><h3 className="font-semibold">{profile.name}</h3><p className="mt-1 text-[var(--secondary)]">Confirmed UNC start: {confirmedStart ? calendarDate(profile.uncStartDate) : "Not confirmed"}</p>{confirmedStart && <p className="mt-1 text-xs text-[var(--secondary)]">Source: {profile.affiliationSource}</p>}</div>
        <form key={`${profile.id}-${formRevision}`} onSubmit={(event) => void save(event)}><fieldset disabled={busy} className="grid gap-3 text-sm sm:grid-cols-2">
          <label>Preferred building<input name="building" maxLength={500} defaultValue={profile.preferredBuilding ?? ""} placeholder="For example, Brooks or Sitterson" className="ui-field mt-1"/></label>
          <label>Required features<input name="features" defaultValue={profile.requiredFeatures.join(", ")} placeholder="projector, accessible seating" aria-describedby="my-features-help" className="ui-field mt-1"/></label>
          <p id="my-features-help" className="text-xs text-[var(--secondary)] sm:col-span-2">Separate required features with commas.</p>
          <fieldset className="sm:col-span-2"><legend className="mb-2 font-medium">Preferred rooms</legend><div className="flex flex-wrap gap-3">{account.rooms.map((room) => <label key={room.id} className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" name="rooms" value={room.id} defaultChecked={profile.preferredRoomIds.includes(room.id)}/> {room.name}</label>)}</div>{!account.rooms.length && <p className="text-[var(--secondary)]">No room records are available yet.</p>}</fieldset>
          <label className="sm:col-span-2">Preference notes<textarea name="notes" rows={2} maxLength={2000} defaultValue={profile.notes ?? ""} className="ui-field mt-1"/></label>
          <PreferredTimeWindowsField initialWindows={profile.preferredTimeWindows}/>
          <button className="ui-button ui-button-primary min-h-11" disabled={busy}>Save my preferences</button>
        </fieldset></form>
        <details className="evidence-details border-t border-[var(--rule)] pt-3"><summary>My recorded teaching history ({account.history.length})</summary><p className="mt-2 text-xs leading-5 text-[var(--secondary)]">Showing up to the latest 200 records. History and UNC start dates are confirmed by schedulers. App sign-in dates do not establish employment tenure.</p>{account.history.length ? <ul className="space-y-3 py-3 text-sm">{account.history.map((item) => <li key={item.id} className="border-t border-[var(--rule)] pt-3"><p className="font-medium">{item.term} · {item.courseCode ?? item.courseLabel}{item.courseTopic ? ` · ${item.courseTopic}` : ""}</p><p className="mt-1 text-[var(--secondary)]">{item.room.name} · {item.verified ? "Verified record" : "Awaiting verification"}</p>{item.evidenceSource && <p className="mt-1 text-xs text-[var(--secondary)]">Source: {item.evidenceSource}</p>}</li>)}</ul> : <p className="my-3 text-sm text-[var(--secondary)]">No teaching history is recorded here. This does not establish that you are new to the course.</p>}</details>
      </>}
      {account.note && <p className="text-xs leading-5 text-[var(--secondary)]">{account.note}</p>}
    </div>}
  </details>;
}
