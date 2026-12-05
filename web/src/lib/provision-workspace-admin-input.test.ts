import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { administratorProvisionDescription, administratorProvisionInput } from "../../scripts/workspace-admin-input";

const tenant = "11111111-1111-4111-8111-111111111111", object = "22222222-2222-4222-8222-222222222222", issuer = "https://idp.fictional.invalid/CaseSensitiveIssuer";
beforeEach(() => { vi.stubEnv("DATABASE_URL", "postgresql://fictional@127.0.0.1:1/unreachable"); vi.stubEnv("AUTH_UNC_EMAIL_DOMAINS", "unc.edu"); vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ISSUER", `https://login.microsoftonline.com/${tenant}/v2.0`); vi.stubEnv("UNC_SAML_IDP_ISSUER", issuer); });
afterEach(() => vi.unstubAllEnvs());

describe("operator first-administrator SAML preparation", () => {
  it("preserves the Entra default and confirmed directory binding", () => {
    expect(administratorProvisionInput(["--email", " Faculty@UNC.EDU ", "--object-id", object])).toEqual({ email: "faculty@unc.edu", provider: "microsoft-entra-id", providerSubject: object, providerTenantId: tenant, apply: false });
  });
  it("requires an explicit SAML subject, preserves issuer case and defaults to review", () => {
    expect(() => administratorProvisionInput(["--email", "faculty@unc.edu", "--provider", "unc-saml"])).toThrow(/confirmed/);
    const input = administratorProvisionInput(["--email", "faculty@unc.edu", "--provider", "unc-saml", "--subject", "IAM-confirmed-fictional-42"]);
    expect(input).toMatchObject({ providerSubject: "IAM-confirmed-fictional-42", providerTenantId: issuer, apply: false });
    const description = JSON.stringify(administratorProvisionDescription(input)); expect(description).not.toContain(input.providerSubject); expect(description).toContain("sha256:");
  });
  it("rejects noninstitutional accounts, missing database selection and malformed identity issuers", () => {
    const args = ["--email", "faculty@unc.edu", "--provider", "unc-saml", "--subject", "confirmed"];
    for (const invalid of ["http://idp.invalid", "https://user:password@idp.invalid", "https://idp.invalid/#fragment", "relative"]) { vi.stubEnv("UNC_SAML_IDP_ISSUER", invalid); expect(() => administratorProvisionInput(args)).toThrow(); }
    vi.stubEnv("UNC_SAML_IDP_ISSUER", issuer); expect(() => administratorProvisionInput(["--email", "faculty@attacker.invalid", ...args.slice(2)])).toThrow();
    vi.stubEnv("DATABASE_URL", ""); expect(() => administratorProvisionInput(args)).toThrow();
  });
  it("accepts a confirmed URN issuer but rejects duplicate or cross-provider identity arguments", () => {
    const args = ["--email", "faculty@unc.edu", "--provider", "unc-saml", "--subject", "confirmed"];
    vi.stubEnv("UNC_SAML_IDP_ISSUER", "urn:fictional:approved-idp"); expect(administratorProvisionInput([...args, "--apply"])).toMatchObject({ apply: true, providerTenantId: "urn:fictional:approved-idp" });
    for (const extra of [["--subject", "other"], ["--object-id", object], ["--apply", "--apply"], ["--unknown", "value"]]) expect(() => administratorProvisionInput([...args, ...extra])).toThrow();
  });
  it("runs the actual CLI dry run without opening an unreachable database and redacts the stable subject", () => {
    const script = fileURLToPath(new URL("../../scripts/provision-workspace-admin.ts", import.meta.url));
    const output = execFileSync(process.execPath, ["--import", "tsx", script, "--provider", "unc-saml", "--email", "faculty@unc.edu", "--subject", "fictional-stable-private-subject"], {
      encoding: "utf8", timeout: 10_000, env: { NODE_ENV: "test", PATH: process.env.PATH, DATABASE_URL: "postgresql://fictional@127.0.0.1:1/unreachable", AUTH_UNC_EMAIL_DOMAINS: "unc.edu", UNC_SAML_IDP_ISSUER: issuer },
    });
    expect(JSON.parse(output)).toMatchObject({ provider: "unc-saml", operation: "review only; no records changed", confirmedSubjectConfigured: true });
    expect(output).not.toContain("fictional-stable-private-subject");
  });
});
