import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceIdentity } from "@/lib/workspace-identity";
const d = vi.hoisted(() => ({ auth: vi.fn(), authorize: vi.fn(), access: vi.fn(), demo: vi.fn(), saml: vi.fn(), clearSaml: vi.fn(), providerSignOut: vi.fn(), config: null as unknown }));
vi.mock("next-auth", () => ({ default: (config: unknown) => { d.config = config; return { auth: d.auth, handlers: {}, signIn: vi.fn(), signOut: d.providerSignOut }; } }));
vi.mock("@/services/workspace-access", () => ({ authorizeWorkspaceSignIn: d.authorize, workspaceAccessForIdentity: d.access }));
vi.mock("@/lib/demo-accounts", () => ({ readDemoAccess: d.demo }));
vi.mock("@/lib/unc-saml-session", () => ({ readUncSamlSession: d.saml, clearUncSamlSession: d.clearSaml }));
import { devAdmin, requireAdmin, requireWorkspaceAccess, requireWorkspaceAdministrator, signOut, workspaceSignInProviders } from "./auth";
const identity: WorkspaceIdentity = { provider: "google", subject: "verified-provider-subject", tenantId: null, email: "faculty@unc.edu" };
type Callbacks = {
  signIn: (input: { user: { email: string; workspaceIdentity?: WorkspaceIdentity }, account: { provider: string; providerAccountId: string } | null, profile: unknown }) => Promise<boolean>;
  jwt: (input: { token: Record<string, unknown>; user: { workspaceIdentity?: WorkspaceIdentity }; account: unknown }) => Promise<Record<string, unknown>>;
  session: (input: { session: { user: { email: string | null }; workspaceIdentity?: WorkspaceIdentity | null }; token: Record<string, unknown> }) => Promise<{ user: { email: string | null }; workspaceIdentity?: WorkspaceIdentity | null }>;
};
const callbacks = () => (d.config as { callbacks: Callbacks }).callbacks;
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("NODE_ENV", "test"); vi.stubEnv("AUTH_DEV_ADMIN", ""); d.saml.mockResolvedValue({ present: false, identity: null }); d.auth.mockResolvedValue({ user: { email: identity.email }, workspaceIdentity: identity }); });
afterEach(() => vi.unstubAllEnvs());

describe("workspace authorization boundaries", () => {
  it("allows schedulers to plan but never to manage email grants", async () => {
    d.access.mockResolvedValue({ email: identity.email, role: "SCHEDULER" });
    expect(await requireAdmin()).toBe(identity.email);
    expect(await requireWorkspaceAdministrator()).toBeNull();
    d.access.mockResolvedValue({ email: identity.email, role: "ADMIN" });
    expect(await requireWorkspaceAdministrator()).toBe(identity.email);
  });
  it("lets faculty and viewers read their workspace without obtaining scheduling authority", async () => {
    for (const role of ["FACULTY", "VIEWER"]) {
      d.access.mockResolvedValue({ email: identity.email, role });
      expect(await requireWorkspaceAccess()).toMatchObject({ role });
      expect(await requireAdmin()).toBeNull(); expect(await requireWorkspaceAdministrator()).toBeNull();
    }
  });
  it("rejects email-only legacy sessions and ignores cached role claims", async () => {
    d.auth.mockResolvedValue({ user: { email: "owner@unc.edu", role: "ADMIN" } });
    expect(await requireAdmin()).toBeNull(); expect(d.access).not.toHaveBeenCalled();
    d.auth.mockResolvedValue({ user: { email: identity.email, role: "ADMIN" }, workspaceIdentity: identity });
    d.access.mockResolvedValue(null);
    expect(await requireAdmin()).toBeNull();
  });
  it("ignores the local development administrator in production", async () => {
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("AUTH_DEV_ADMIN", "demo@localhost.invalid"); d.auth.mockResolvedValue(null);
    expect(devAdmin()).toBeNull(); expect(await requireWorkspaceAccess()).toBeNull();
  });
  it("keeps the already authorized local-only demo identity explicit", async () => {
    vi.stubEnv("AUTH_DEV_ADMIN", "demo@localhost.invalid");
    expect(await requireWorkspaceAccess()).toMatchObject({ email: "demo@localhost.invalid", role: "ADMIN", source: "development" });
    expect(d.auth).not.toHaveBeenCalled();
  });
  it("never falls back to the fixed development administrator in account-switching mode", async () => {
    vi.stubEnv("AUTH_DEV_ADMIN", "demo@localhost.invalid"); vi.stubEnv("COMP523_DEMO_ACCOUNTS", "true");
    const faculty = { email: "faculty@localhost.invalid", role: "FACULTY", source: "development" };
    d.demo.mockResolvedValue(faculty);
    expect(devAdmin()).toBeNull(); expect(await requireWorkspaceAccess()).toBe(faculty); expect(await requireAdmin()).toBeNull();
    d.demo.mockResolvedValue(null); expect(await requireWorkspaceAccess()).toBeNull();
    expect(d.auth).not.toHaveBeenCalled();
  });
  it("rechecks native SAML grants and never falls back to another provider for an invalid native session", async () => {
    const saml = { ...identity, provider: "unc-saml", tenantId: "https://idp.fictional.invalid/idp" };
    d.saml.mockResolvedValue({ present: true, identity: saml }); d.access.mockResolvedValue(null);
    expect(await requireWorkspaceAccess()).toBeNull(); expect(d.access).toHaveBeenCalledWith(saml); expect(d.auth).not.toHaveBeenCalled();
    d.access.mockClear(); d.saml.mockResolvedValue({ present: true, identity: null });
    expect(await requireWorkspaceAccess()).toBeNull(); expect(d.access).not.toHaveBeenCalled();
  });
  it("clears native and Auth.js sessions together on sign-out", async () => {
    await signOut({ redirect: false });
    expect(d.clearSaml).toHaveBeenCalledOnce(); expect(d.providerSignOut).toHaveBeenCalledWith({ redirect: false });
  });
});

describe("verified session construction", () => {
  it("places only the verified identity into the token; roles remain database state", async () => {
    const user: { email: string; workspaceIdentity?: WorkspaceIdentity } = { email: "untrusted-display@elsewhere.invalid" }; d.authorize.mockResolvedValue(identity);
    expect(await callbacks().signIn({ user, account: { provider: "google", providerAccountId: identity.subject }, profile: {} })).toBe(true);
    expect(user).toMatchObject({ email: identity.email, workspaceIdentity: identity });
    expect(d.clearSaml).toHaveBeenCalledOnce();
    const token = await callbacks().jwt({ token: {}, user, account: {} });
    expect(token).toEqual({ workspaceIdentity: identity });
    const session = await callbacks().session({ session: { user: { email: "old@unc.edu" } }, token });
    expect(session.user.email).toBe(identity.email);
  });
  it("fails closed on identity rejection and does not disclose provider or database failures", async () => {
    d.authorize.mockResolvedValue(null);
    expect(await callbacks().signIn({ user: { email: identity.email }, account: { provider: "google", providerAccountId: identity.subject }, profile: {} })).toBe(false);
    d.authorize.mockRejectedValue(new Error("private credentials"));
    expect(await callbacks().signIn({ user: { email: identity.email }, account: { provider: "google", providerAccountId: identity.subject }, profile: {} })).toBe(false);
  });
  it("advertises Entra only with a configured organization tenant, never common accounts", () => {
    vi.stubEnv("AUTH_GOOGLE_ID", ""); vi.stubEnv("AUTH_GOOGLE_SECRET", "");
    vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ID", "client"); vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_SECRET", "test-placeholder");
    vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ISSUER", "https://login.microsoftonline.com/common/v2.0");
    expect(workspaceSignInProviders()).toEqual([]);
    vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ISSUER", "https://login.microsoftonline.com/11111111-1111-4111-8111-111111111111/v2.0");
    expect(workspaceSignInProviders()).toContainEqual(expect.objectContaining({ id: "microsoft-entra-id" }));
  });
});
