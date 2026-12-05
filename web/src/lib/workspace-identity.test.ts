import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootstrapAdministrator, configuredEntraTenant, entraDirectoryIdentity, googleIdentity, institutionEmail, normalizedEmail, parseWorkspaceIdentity } from "./workspace-identity";

const tenant = "11111111-1111-4111-8111-111111111111";
const oid = "22222222-2222-4222-8222-222222222222";
beforeEach(() => { vi.stubEnv("AUTH_UNC_EMAIL_DOMAINS", "unc.edu"); vi.stubEnv("ADMIN_EMAILS", "owner@unc.edu"); vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ISSUER", `https://login.microsoftonline.com/${tenant}/v2.0`); });
afterEach(() => vi.unstubAllEnvs());

describe("university provider identity", () => {
  it("matches exact configured domains rather than accepting deceptive suffixes", () => {
    expect(normalizedEmail(" Faculty@UNC.EDU ")).toBe("faculty@unc.edu");
    expect(institutionEmail("faculty@unc.edu")).toBe(true);
    expect(institutionEmail("faculty@unc.edu.attacker.invalid")).toBe(false);
    expect(institutionEmail("faculty@cs.unc.edu")).toBe(false);
    vi.stubEnv("AUTH_UNC_EMAIL_DOMAINS", "unc.edu,cs.unc.edu");
    expect(institutionEmail("faculty@cs.unc.edu")).toBe(true);
    expect(normalizedEmail("Name <faculty@unc.edu>")).toBeNull();
  });
  it("never interprets an empty or wildcard domain setting as public registration", () => {
    vi.stubEnv("AUTH_UNC_EMAIL_DOMAINS", "*, ");
    expect(institutionEmail("faculty@unc.edu")).toBe(false);
    expect(bootstrapAdministrator("OWNER@UNC.EDU")).toBe(true);
    expect(bootstrapAdministrator("someone@unc.edu")).toBe(false);
  });
  it("requires Google's verified email and the exact provider account subject", () => {
    const profile = { sub: "google-subject", email: "faculty@unc.edu", email_verified: true };
    expect(googleIdentity(profile, profile.sub)).toEqual({ provider: "google", subject: profile.sub, tenantId: null, email: profile.email });
    expect(googleIdentity({ ...profile, email_verified: false }, profile.sub)).toBeNull();
    expect(googleIdentity({ ...profile, email_verified: "true" }, profile.sub)).toBeNull();
    expect(googleIdentity(profile, "other-subject")).toBeNull();
  });
  it("requires a configured single tenant and refuses common/personal provider issuers", () => {
    expect(configuredEntraTenant()).toBe(tenant);
    for (const issuer of ["https://login.microsoftonline.com/common/v2.0", "https://login.microsoftonline.com/organizations/v2.0", "https://attacker.invalid/tenant/v2.0"]) {
      vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ISSUER", issuer);
      expect(configuredEntraTenant()).toBeNull();
    }
  });
  it("uses the validated directory object and tenant rather than a mutable Microsoft email", () => {
    const profile = { oid, tid: tenant, iss: `https://login.microsoftonline.com/${tenant}/v2.0`, email: "mutable@elsewhere.invalid" };
    expect(entraDirectoryIdentity(profile)).toEqual({ subject: oid, tenantId: tenant });
    expect(entraDirectoryIdentity({ ...profile, tid: oid })).toBeNull();
    expect(entraDirectoryIdentity({ ...profile, iss: "https://attacker.invalid" })).toBeNull();
    expect(entraDirectoryIdentity({ ...profile, acct: 1 })).toBeNull();
    expect(entraDirectoryIdentity({ email: "faculty@unc.edu" })).toBeNull();
  });
  it("rejects old or malformed session markers instead of trusting an email-only session", () => {
    expect(parseWorkspaceIdentity({ email: "faculty@unc.edu" })).toBeNull();
    expect(parseWorkspaceIdentity({ provider: "google", subject: "subject", tenantId: null, email: "faculty@unc.edu" })).not.toBeNull();
    expect(parseWorkspaceIdentity({ provider: "microsoft-entra-id", subject: "subject", tenantId: tenant, email: "faculty@unc.edu" })).toBeNull();
  });
});
