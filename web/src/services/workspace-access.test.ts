import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({
  emailAccessGrant: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
  workspaceUnit: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  instructorProfile: { findUnique: vi.fn(), findMany: vi.fn() },
  accessAudit: { findMany: vi.fn(), create: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { authorizeWorkspaceSignIn, changeWorkspaceAccess, listWorkspaceAccess, workspaceAccessForIdentity } from "./workspace-access";
const tenant = "11111111-1111-4111-8111-111111111111";
const oid = "22222222-2222-4222-8222-222222222222";
const identity = { provider: "google" as const, subject: "google-faculty", tenantId: null, email: "faculty@unc.edu" };
const baseGrant = () => ({ id: "grant-1", email: identity.email, role: "FACULTY", unitId: "unit-1", instructorId: "instructor-1", active: true, provider: identity.provider, providerSubject: identity.subject, providerTenantId: null, firstSignedInAt: null, lastSignedInAt: null, unit: { id: "unit-1", name: "Computer Science", school: "Arts and Sciences", active: true } });
const change = (extra = {}) => ({ kind: "grant", email: "faculty@unc.edu", role: "FACULTY", unitId: "unit-1", instructorId: "instructor-1", active: true, ...extra });
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("AUTH_UNC_EMAIL_DOMAINS", "unc.edu"); vi.stubEnv("ADMIN_EMAILS", "owner@unc.edu");
  vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ISSUER", `https://login.microsoftonline.com/${tenant}/v2.0`);
  db.$transaction.mockImplementation(async (operation: (tx: typeof db) => Promise<unknown>) => operation(db));
  db.emailAccessGrant.findUnique.mockResolvedValue(baseGrant()); db.emailAccessGrant.findFirst.mockResolvedValue(null);
  db.workspaceUnit.findUnique.mockResolvedValue({ id: "unit-1", active: true });
  db.instructorProfile.findUnique.mockResolvedValue({ id: "instructor-1" });
  db.emailAccessGrant.update.mockImplementation(async (input) => ({ ...baseGrant(), ...input.data }));
  db.emailAccessGrant.create.mockImplementation(async (input) => ({ ...baseGrant(), ...input.data }));
});
afterEach(() => vi.unstubAllEnvs());

describe("fresh workspace access", () => {
  it("rechecks role and active membership on every request so revocation is immediate", async () => {
    expect(await workspaceAccessForIdentity(identity)).toMatchObject({ role: "FACULTY", instructorId: "instructor-1", source: "grant" });
    db.emailAccessGrant.findUnique.mockResolvedValue({ ...baseGrant(), active: false });
    expect(await workspaceAccessForIdentity(identity)).toBeNull();
    expect(db.emailAccessGrant.findUnique).toHaveBeenCalledTimes(2);
  });
  it("rejects inactive units, other provider subjects and unapproved email domains", async () => {
    for (const grant of [{ ...baseGrant(), unit: { ...baseGrant().unit, active: false } }, { ...baseGrant(), providerSubject: "other" }, { ...baseGrant(), email: "faculty@unc.edu.attacker.invalid" }]) {
      db.emailAccessGrant.findUnique.mockResolvedValue(grant);
      expect(await workspaceAccessForIdentity(identity)).toBeNull();
    }
  });
});

describe("provider sign-in binding", () => {
  it("does not grant arbitrary UNC addresses access, even when email is verified", async () => {
    db.emailAccessGrant.findUnique.mockResolvedValue(null);
    expect(await authorizeWorkspaceSignIn({ provider: "google", providerAccountId: identity.subject }, { sub: identity.subject, email: identity.email, email_verified: true })).toBeNull();
    expect(db.emailAccessGrant.create).not.toHaveBeenCalled();
  });
  it("binds an approved Google identity once, atomically, and records app sign-in dates", async () => {
    db.emailAccessGrant.findUnique.mockResolvedValue({ ...baseGrant(), provider: null, providerSubject: null });
    db.emailAccessGrant.updateMany.mockResolvedValue({ count: 1 });
    expect(await authorizeWorkspaceSignIn({ provider: "google", providerAccountId: identity.subject }, { sub: identity.subject, email: identity.email, email_verified: true })).toEqual(identity);
    expect(db.emailAccessGrant.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "grant-1", provider: null, providerSubject: null, providerTenantId: null } }));
    expect(db.emailAccessGrant.update).toHaveBeenCalledWith(expect.objectContaining({ data: { firstSignedInAt: expect.any(Date), lastSignedInAt: expect.any(Date) } }));
    expect(db.accessAudit.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "IDENTITY_BOUND", actorEmail: identity.email }) }));
  });
  it("rejects an identity already bound to another account and loses no race to another first binding", async () => {
    db.emailAccessGrant.findUnique.mockResolvedValue({ ...baseGrant(), provider: null, providerSubject: null });
    db.emailAccessGrant.findFirst.mockResolvedValue({ id: "other-grant" });
    const account = { provider: "google", providerAccountId: identity.subject };
    const profile = { sub: identity.subject, email: identity.email, email_verified: true };
    expect(await authorizeWorkspaceSignIn(account, profile)).toBeNull();
    expect(db.emailAccessGrant.updateMany).not.toHaveBeenCalled();
    db.emailAccessGrant.findFirst.mockResolvedValue(null); db.emailAccessGrant.updateMany.mockResolvedValue({ count: 0 });
    expect(await authorizeWorkspaceSignIn(account, profile)).toBeNull();
    expect(db.emailAccessGrant.update).not.toHaveBeenCalled();
  });
  it("does not allow a new provider subject to take over an already linked email", async () => {
    expect(await authorizeWorkspaceSignIn({ provider: "google", providerAccountId: "different" }, { sub: "different", email: identity.email, email_verified: true })).toBeNull();
    expect(db.emailAccessGrant.update).not.toHaveBeenCalled();
  });
  it("authorizes Entra only by a prebound object ID and tenant; mutable token email is ignored", async () => {
    const profile = { sub: "entra-subject", oid, tid: tenant, iss: `https://login.microsoftonline.com/${tenant}/v2.0`, email: "not-the-grant@elsewhere.invalid" };
    const account = { provider: "microsoft-entra-id", providerAccountId: profile.sub };
    expect(await authorizeWorkspaceSignIn(account, profile)).toBeNull();
    db.emailAccessGrant.findFirst.mockResolvedValue({ ...baseGrant(), provider: "microsoft-entra-id", providerSubject: oid, providerTenantId: tenant });
    expect(await authorizeWorkspaceSignIn(account, profile)).toEqual({ provider: "microsoft-entra-id", subject: oid, tenantId: tenant, email: identity.email });
    expect(db.emailAccessGrant.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({ where: { provider: "microsoft-entra-id", providerSubject: oid, providerTenantId: tenant } }));
  });
  it("bootstrap configuration creates only the explicitly named verified administrator", async () => {
    db.emailAccessGrant.findUnique.mockResolvedValue(null); db.emailAccessGrant.updateMany.mockResolvedValue({ count: 1 });
    db.emailAccessGrant.create.mockImplementation(async (input) => ({ ...baseGrant(), ...input.data, provider: null, providerSubject: null, providerTenantId: null, unit: null }));
    const owner = { provider: "google", providerAccountId: "owner-sub" };
    expect(await authorizeWorkspaceSignIn(owner, { sub: owner.providerAccountId, email: "owner@unc.edu", email_verified: true })).toMatchObject({ email: "owner@unc.edu" });
    expect(db.emailAccessGrant.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ email: "owner@unc.edu", role: "ADMIN", createdBy: "bootstrap-config" }) }));
  });
});

describe("administrator permission changes", () => {
  it("rejects actor spoofing and unapproved domains before any change", async () => {
    await expect(changeWorkspaceAccess(change({ actorEmail: "forged@unc.edu" }), "owner@unc.edu")).rejects.toMatchObject({ status: 400 });
    await expect(changeWorkspaceAccess(change({ email: "other@attacker.invalid" }), "owner@unc.edu")).rejects.toMatchObject({ status: 400 });
    expect(db.emailAccessGrant.update).not.toHaveBeenCalled();
  });
  it("prevents self-revocation, self-downgrade and deactivation of the current administrator's own unit", async () => {
    db.emailAccessGrant.findUnique.mockResolvedValue({ ...baseGrant(), email: "owner@unc.edu", role: "ADMIN" });
    await expect(changeWorkspaceAccess(change({ email: "owner@unc.edu", active: false }), "owner@unc.edu")).rejects.toMatchObject({ status: 409 });
    await expect(changeWorkspaceAccess(change({ email: "owner@unc.edu", role: "VIEWER" }), "owner@unc.edu")).rejects.toMatchObject({ status: 409 });
    await expect(changeWorkspaceAccess({ kind: "unit", id: "unit-1", name: "CS", active: false }, "owner@unc.edu")).rejects.toMatchObject({ status: 409 });
  });
  it("preserves a last active administrator even when another operator is using bootstrap access", async () => {
    db.emailAccessGrant.findUnique.mockResolvedValue({ ...baseGrant(), role: "ADMIN" }); db.emailAccessGrant.count.mockResolvedValue(0);
    await expect(changeWorkspaceAccess(change({ role: "VIEWER" }), "owner@unc.edu")).rejects.toMatchObject({ status: 409 });
    expect(db.emailAccessGrant.update).not.toHaveBeenCalled();
  });
  it("requires valid active unit and instructor references before saving", async () => {
    db.workspaceUnit.findUnique.mockResolvedValue({ id: "unit-1", active: false });
    await expect(changeWorkspaceAccess(change(), "owner@unc.edu")).rejects.toMatchObject({ status: 400 });
    db.workspaceUnit.findUnique.mockResolvedValue({ id: "unit-1", active: true }); db.instructorProfile.findUnique.mockResolvedValue(null);
    await expect(changeWorkspaceAccess(change(), "owner@unc.edu")).rejects.toMatchObject({ status: 400 });
  });
  it("does not let an administrator silently replace a linked provider identity", async () => {
    await expect(changeWorkspaceAccess(change({ provider: null, providerSubject: null, providerTenantId: null }), "owner@unc.edu")).rejects.toMatchObject({ status: 409 });
    expect(db.emailAccessGrant.update).not.toHaveBeenCalled();
  });
  it("stores an explicit Entra directory binding and server-selected audit actor", async () => {
    db.emailAccessGrant.findUnique.mockResolvedValue(null);
    await changeWorkspaceAccess(change({ provider: "microsoft-entra-id", providerSubject: oid.toUpperCase(), providerTenantId: tenant }), "owner@unc.edu");
    expect(db.emailAccessGrant.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ provider: "microsoft-entra-id", providerSubject: oid, providerTenantId: tenant, createdBy: "owner@unc.edu" }) }));
    expect(db.accessAudit.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorEmail: "owner@unc.edu", action: "ACCESS_CREATED", targetEmail: identity.email }) }));
  });
  it("preserves a linked SAML issuer exactly when changing role or revoking access", async () => {
    const binding = { provider: "unc-saml", providerSubject: "stable-subject", providerTenantId: "https://idp.fictional.invalid/CaseSensitiveIssuer" };
    db.emailAccessGrant.findUnique.mockResolvedValue({ ...baseGrant(), ...binding });
    await changeWorkspaceAccess(change({ ...binding, role: "VIEWER", active: false }), "owner@unc.edu");
    expect(db.emailAccessGrant.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ ...binding, role: "VIEWER", active: false }) }));
    await expect(changeWorkspaceAccess(change({ ...binding, providerSubject: "different-subject" }), "owner@unc.edu")).rejects.toMatchObject({ status: 409 });
  });
  it("does not let an operator prebind an unverified SAML subject", async () => {
    db.emailAccessGrant.findUnique.mockResolvedValue(null);
    await expect(changeWorkspaceAccess(change({ provider: "unc-saml", providerSubject: "guessed", providerTenantId: "https://idp.fictional.invalid" }), "owner@unc.edu")).rejects.toMatchObject({ status: 400 });
    expect(db.emailAccessGrant.create).not.toHaveBeenCalled();
  });
  it("changes grants and writes a before/after audit record in the same transaction", async () => {
    await changeWorkspaceAccess(change({ role: "SCHEDULER" }), "owner@unc.edu");
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(db.accessAudit.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ details: expect.objectContaining({ before: expect.objectContaining({ role: "FACULTY" }), after: expect.objectContaining({ role: "SCHEDULER" }) }) }) }));
  });
  it("lists permissions only within explicit bounded admin records", async () => {
    for (const method of [db.workspaceUnit.findMany, db.emailAccessGrant.findMany, db.instructorProfile.findMany, db.accessAudit.findMany]) method.mockResolvedValue([]);
    expect(await listWorkspaceAccess()).toMatchObject({ units: [], grants: [], instructors: [], audit: [], limits: { grants: 500 } });
  });
});
