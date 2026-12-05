"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

type Role = "VIEWER" | "FACULTY" | "SCHEDULER" | "ADMIN";
interface Unit { id: string; name: string; school: string | null; active: boolean; updatedAt?: string }
interface Instructor { id: string; name: string; email: string | null }
interface Grant {
  id: string; email: string; role: Role; unitId: string | null; instructorId: string | null; active: boolean;
  provider?: string | null; providerSubject?: string | null; providerTenantId?: string | null;
  firstSignedInAt?: string | null; lastSignedInAt?: string | null; updatedAt?: string;
}
interface Audit { id: string; actorEmail: string; action: string; targetEmail: string | null; details: unknown; createdAt: string }
interface AccessRecords { units: Unit[]; grants: Grant[]; instructors: Instructor[]; audit: Audit[]; truncated?: { units?: boolean; grants?: boolean; instructors?: boolean } }

const roles: { value: Role; label: string }[] = [
  { value: "VIEWER", label: "Viewer" }, { value: "FACULTY", label: "Faculty" },
  { value: "SCHEDULER", label: "Scheduler" }, { value: "ADMIN", label: "Administrator" },
];
const field = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
function serverError(payload: unknown, fallback: string): string {
  return payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string" ? payload.error.slice(0, 500) : fallback;
}
function isRecords(payload: unknown): payload is AccessRecords {
  if (!payload || typeof payload !== "object") return false;
  const value = payload as Partial<AccessRecords>;
  return Array.isArray(value.units) && value.units.every((unit) => typeof unit.id === "string" && typeof unit.name === "string" && typeof unit.active === "boolean")
    && Array.isArray(value.grants) && value.grants.every((grant) => typeof grant.id === "string" && typeof grant.email === "string" && typeof grant.active === "boolean" && roles.some((role) => role.value === grant.role))
    && Array.isArray(value.instructors) && value.instructors.every((instructor) => typeof instructor.id === "string" && typeof instructor.name === "string")
    && Array.isArray(value.audit) && value.audit.every((event) => typeof event.id === "string" && typeof event.action === "string" && typeof event.actorEmail === "string" && typeof event.createdAt === "string");
}
function dateLabel(value: string | null | undefined) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not recorded" : date.toLocaleString();
}

function SignInIdentityFields({ grant }: { grant: Grant | undefined }) {
  const [provider, setProvider] = useState(grant?.provider ?? "");
  const bound = Boolean(grant?.providerSubject);
  return <details className="evidence-details sm:col-span-2">
    <summary>Sign-in identity</summary>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className="sm:col-span-2">Provider<select aria-label="Account sign-in provider" value={provider} onChange={(event) => setProvider(event.target.value)} disabled={bound} className="ui-field"><option value="">UNC ONYEN / Google — bind after verified sign-in</option><option value="google" disabled={!bound}>Google — linked identity</option><option value="unc-saml" disabled={!bound}>UNC ONYEN — linked SAML identity</option><option value="microsoft-entra-id">Microsoft Entra — approved directory identity</option></select></label>
      <input type="hidden" name="provider" value={provider}/>
      {provider === "microsoft-entra-id" ? <>
        <label>Directory object ID<input name="providerSubject" required readOnly={bound} defaultValue={grant?.providerSubject ?? ""} pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" autoComplete="off" className="ui-field"/></label>
        <label>Directory tenant ID<input name="providerTenantId" required readOnly={bound} defaultValue={grant?.providerTenantId ?? ""} pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" autoComplete="off" className="ui-field"/></label>
        <p className="text-xs leading-5 text-[var(--secondary)] sm:col-span-2">Use IDs from the approved university directory. They cannot be inferred from an email address. Linked identities cannot be changed here.</p>
      </> : <>
        <input type="hidden" name="providerSubject" value={grant?.providerSubject ?? ""}/>
        <input type="hidden" name="providerTenantId" value={grant?.providerTenantId ?? ""}/>
        <p className="text-xs leading-5 text-[var(--secondary)] sm:col-span-2">Google must verify the permitted email before the account is linked. Existing sign-in identities cannot be changed here.</p>
      </>}
    </div>
  </details>;
}

export default function AdminAccessPanel() {
  const [records, setRecords] = useState<AccessRecords | null>(null);
  const [grantId, setGrantId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const readRequest = useRef<AbortController | null>(null);
  const loadRevision = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; readRequest.current?.abort(); };
  }, []);
  const grant = records?.grants.find((item) => item.id === grantId);
  const unit = records?.units.find((item) => item.id === unitId);

  async function readRecords() {
    readRequest.current?.abort();
    const request = new AbortController();
    readRequest.current = request;
    const response = await fetch("/api/admin/access", { cache: "no-store", signal: request.signal });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new Error(serverError(payload, "Access records could not be loaded."));
    if (!isRecords(payload)) throw new Error("Access records were incomplete. Try loading them again.");
    if (mounted.current && !request.signal.aborted) setRecords(payload);
  }
  async function load() {
    const revision = ++loadRevision.current;
    setBusy(true); setError(null);
    try { await readRecords(); }
    catch (cause) { if (mounted.current && revision === loadRevision.current) setError(cause instanceof Error ? cause.message : "Access records could not be loaded."); }
    finally { if (mounted.current && revision === loadRevision.current) setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>, kind: "grant" | "unit") {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = kind === "grant" ? {
      kind, ...(grantId ? { id: grantId } : {}), email: field(data, "email"), role: field(data, "role"),
      unitId: field(data, "unitId") || null, instructorId: field(data, "instructorId") || null, active: data.has("active"),
      provider: field(data, "provider") || null, providerSubject: field(data, "providerSubject") || null, providerTenantId: field(data, "providerTenantId") || null,
    } : { kind, ...(unitId ? { id: unitId } : {}), name: field(data, "name"), school: field(data, "school") || null, active: data.has("active") };
    setBusy(true); setError(null); setNotice("");
    try {
      const response = await fetch("/api/admin/access", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(serverError(payload, "The access record could not be saved."));
      await readRecords();
      if (!mounted.current) return;
      if (payload && typeof payload === "object" && "id" in payload && typeof payload.id === "string") {
        if (kind === "grant") setGrantId(payload.id); else setUnitId(payload.id);
      }
      setNotice(kind === "grant" ? "Email permissions saved." : "Department saved.");
    } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : "The access record could not be saved."); }
    finally { if (mounted.current) setBusy(false); }
  }

  return <details className="course-panel view-panel mb-5" onToggle={(event) => {
    if (event.currentTarget.open && !records && !busy) void load();
  }}>
    <summary className="cursor-pointer text-base font-semibold">Email access and departments</summary>
    <p className="my-3 text-sm text-[var(--secondary)]">Permissions apply after verified university sign-in.</p>
    {error && <div className="notice notice-error"><p role="alert">{error}</p><button type="button" disabled={busy} className="ui-button mt-2" onClick={() => void load()}>Reload access records</button></div>}
    {notice && <p role="status" className="notice text-[var(--success)]">{notice}</p>}
    {busy && <p role="status" className="my-3 text-sm text-[var(--secondary)]">Loading or saving permissions…</p>}
    {records && <div className="admin-access-records space-y-6">
      {records.truncated && Object.values(records.truncated).some(Boolean) && <p className="notice notice-warning">Some departments, accounts or instructors exceed this view’s limit. This list is incomplete; confirm the full records before editing access.</p>}
      <section className="space-y-3 border-t border-[var(--rule)] pt-5" aria-labelledby="access-grants-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 id="access-grants-heading" className="font-semibold">Email permissions</h3><span className="text-xs text-[var(--secondary)]">{records.grants.length} recorded accounts</span></div>
        <label className="block text-sm">Account to edit<select aria-label="Account to edit" disabled={busy} className="ui-field mt-2" value={grantId} onChange={(event) => { setGrantId(event.target.value); setNotice(""); }}><option value="">Add an account</option>{records.grants.map((item) => <option key={item.id} value={item.id}>{item.email}{item.active ? "" : " (disabled)"}</option>)}</select></label>
        <form key={`grant-${grantId}-${grant?.updatedAt ?? ""}`} onSubmit={(event) => void save(event, "grant")}><fieldset disabled={busy} className="grid gap-3 text-sm sm:grid-cols-2">
          <label>University email<input name="email" type="email" autoComplete="off" required maxLength={254} defaultValue={grant?.email ?? ""} readOnly={Boolean(grant)} className="ui-field" aria-describedby="access-email-help"/></label>
          <label>Role<select aria-label="Account role" name="role" defaultValue={grant?.role ?? "VIEWER"} className="ui-field"><option value="VIEWER">Viewer</option><option value="FACULTY">Faculty</option><option value="SCHEDULER">Scheduler</option><option value="ADMIN">Administrator</option></select></label>
          <label>Department<select aria-label="Account department" name="unitId" defaultValue={grant?.unitId ?? ""} className="ui-field"><option value="">Not assigned</option>{records.units.filter((item) => item.active || item.id === grant?.unitId).map((item) => <option key={item.id} value={item.id}>{item.name}{item.school ? ` — ${item.school}` : ""}{item.active ? "" : " (inactive)"}</option>)}</select></label>
          <label>Linked instructor<select aria-label="Account instructor" name="instructorId" defaultValue={grant?.instructorId ?? ""} className="ui-field"><option value="">Not linked</option>{records.instructors.map((item) => <option key={item.id} value={item.id}>{item.name}{item.email ? ` — ${item.email}` : ""}</option>)}</select></label>
          <p id="access-email-help" className="text-xs leading-5 text-[var(--secondary)] sm:col-span-2">An email address alone does not verify identity. Only administrators manage access; schedulers manage scheduling.</p>
          <SignInIdentityFields grant={grant}/>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="active" defaultChecked={grant?.active ?? true}/> Account enabled</label>
          <button disabled={busy} className="ui-button ui-button-primary min-h-11">Save email permissions</button>
        </fieldset></form>
        {grant && <details className="evidence-details"><summary>Sign-in activity</summary><p className="evidence-details-body">Provider: {grant.provider ?? "Not linked"}<br/>First app sign-in: {dateLabel(grant.firstSignedInAt)}<br/>Last app sign-in: {dateLabel(grant.lastSignedInAt)}<br/>App activity does not establish when an instructor joined UNC.</p></details>}
      </section>

      <section className="space-y-3 border-t border-[var(--rule)] pt-5"><details>
        <summary className="min-h-11 cursor-pointer font-semibold">Schools and departments</summary>
        <p className="my-3 text-xs leading-5 text-[var(--secondary)]">Affiliation labels for this UNC workspace. They do not create separate university workspaces.</p>
        <label className="block text-sm">Department to edit<select aria-label="Department to edit" disabled={busy} className="ui-field mt-2" value={unitId} onChange={(event) => { setUnitId(event.target.value); setNotice(""); }}><option value="">Add a department</option>{records.units.map((item) => <option key={item.id} value={item.id}>{item.name}{item.active ? "" : " (inactive)"}</option>)}</select></label>
        <form key={`unit-${unitId}-${unit?.updatedAt ?? ""}`} className="mt-3" onSubmit={(event) => void save(event, "unit")}><fieldset disabled={busy} className="grid gap-3 text-sm sm:grid-cols-2">
          <label>Department name<input name="name" required maxLength={160} defaultValue={unit?.name ?? ""} className="ui-field"/></label>
          <label>School or college<input name="school" maxLength={160} defaultValue={unit?.school ?? ""} className="ui-field"/></label>
          <label className="flex min-h-11 items-center gap-2"><input name="active" type="checkbox" defaultChecked={unit?.active ?? true}/> Department active</label>
          <button disabled={busy} className="ui-button min-h-11">Save department</button>
        </fieldset></form>
      </details></section>

      <section className="border-t border-[var(--rule)] pt-5"><details>
        <summary className="min-h-11 cursor-pointer font-semibold">Access history ({records.audit.length})</summary>
        {records.audit.length ? <ol className="space-y-3 py-3 text-sm">{records.audit.map((event) => <li key={event.id} className="border-t border-[var(--rule)] pt-3"><p className="font-medium break-words">{event.action}{event.targetEmail ? ` · ${event.targetEmail}` : ""}</p><p className="mt-1 break-words text-xs text-[var(--secondary)]">{dateLabel(event.createdAt)} · {event.actorEmail}</p><details className="mt-2 text-xs"><summary>Change details</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--fill)] p-3">{JSON.stringify(event.details, null, 2)}</pre></details></li>)}</ol> : <p className="py-3 text-sm text-[var(--secondary)]">No access changes recorded.</p>}
      </details></section>
    </div>}
  </details>;
}
