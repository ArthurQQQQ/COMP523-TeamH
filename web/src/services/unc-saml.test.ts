import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { SignedXml } from "xml-crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ states: new Map<string, { key: string; value: string; expiresAt: Date }>(),
  grant: null as null | Record<string, unknown>, audit: vi.fn(), createGrant: vi.fn(), cookies: new Map<string, string>(), setCookie: vi.fn(), signOut: vi.fn() }));
vi.mock("@/lib/prisma", () => {
  const client = {
    samlTransientState: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) => db.states.get(where.key) ?? null),
      deleteMany: vi.fn(async () => { for (const [key, row] of db.states) if (row.expiresAt.getTime() <= Date.now()) db.states.delete(key); }),
    },
    $executeRaw: vi.fn(async (_sql, key: string, value: string, expiresAt: Date) => {
      const row = db.states.get(key); if (row && row.expiresAt.getTime() > Date.now()) return 0;
      db.states.set(key, { key, value, expiresAt }); return 1;
    }),
    $queryRaw: vi.fn(async (_sql, key: string) => {
      const row = db.states.get(key); if (!row || row.expiresAt.getTime() <= Date.now()) return [];
      db.states.delete(key); return [{ value: row.value }];
    }),
    emailAccessGrant: {
      findUnique: vi.fn(async () => db.grant), findFirst: vi.fn(async () => null), create: db.createGrant,
      updateMany: vi.fn(async ({ data }) => { if (!db.grant || db.grant.provider) return { count: 0 }; Object.assign(db.grant, data); return { count: 1 }; }),
      update: vi.fn(async ({ data }) => { Object.assign(db.grant!, data); return db.grant; }),
    }, accessAudit: { create: db.audit },
    $transaction: vi.fn(async (run: (tx: unknown) => unknown) => run(client)),
  };
  return { prisma: client };
});
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (key: string) => db.cookies.has(key) ? { value: db.cookies.get(key) } : undefined, set: db.setCookie }) }));
vi.mock("@/auth", () => ({ signOut: db.signOut }));

import { beginUncSamlLogin, finishUncSamlLogin, uncSamlMetadata } from "./unc-saml";
import { uncSamlConfig, UNC_SAML_COOKIE, UNC_SAML_NONCE_COOKIE, UNC_SAML_SESSION_SECONDS, type UncSamlConfig } from "@/lib/unc-saml-config";
import { clearUncSamlSession, createUncSamlSession, readUncSamlSession, verifyUncSamlSession } from "@/lib/unc-saml-session";
import { authorizeUncSamlSignIn, workspaceAccessForIdentity } from "./workspace-access";
import { POST as loginPost } from "@/app/api/auth/unc-saml/login/route";
import { POST as acsPost } from "@/app/api/auth/unc-saml/acs/route";
import { POST as logoutPost } from "@/app/api/auth/unc-saml/logout/route";
import { GET as metadataGet } from "@/app/api/auth/unc-saml/metadata/route";
import { proposedUncSamlMetadata } from "@/lib/unc-saml-metadata";

const origin = "https://scheduling.fictional.invalid", issuer = "https://idp.fictional.invalid/idp";
let sp: { privateKey: string; cert: string }, idp: { privateKey: string; cert: string };
function certificate(name: string, generateCertificate = (keyFile: string) => execFileSync("openssl", ["req", "-new", "-x509", "-key", keyFile, "-days", "2", "-subj", `/CN=${name}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) {
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const privateKey = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const directory = mkdtempSync(join(tmpdir(), "comp523-saml-certificate-"));
  try {
    // OpenSSL3 supports PKCS#8 PEM filenames; /dev/stdin is not portable across providers.
    // Synthetic fixture keys only: private temporary file, never logged, always removed.
    const keyFile = join(directory, "private-key.pem");
    writeFileSync(keyFile, privateKey, { mode: 0o600, flag: "wx" });
    return { privateKey, cert: generateCertificate(keyFile) };
  } finally { rmSync(directory, { recursive: true, force: true }); }
}
beforeAll(() => { sp = certificate("fictional-scheduling-test" ); idp = certificate("fictional-idp-test"); });
beforeEach(() => {
  vi.clearAllMocks(); db.states.clear(); db.cookies.clear(); db.grant = { id: "grant", email: "faculty@unc.edu", active: true, role: "FACULTY", unitId: "cs", instructorId: null,
    unit: { id: "cs", name: "Computer Science", active: true }, provider: null, providerSubject: null, providerTenantId: null, firstSignedInAt: null };
  for (const [key, value] of Object.entries({ UNC_SAML_ENABLED: "true", UNC_SAML_APPROVED: "true", UNC_SAML_ORIGIN: origin,
    UNC_SAML_SP_ENTITY_ID: `${origin}/metadata`, UNC_SAML_IDP_ISSUER: issuer, UNC_SAML_IDP_SSO_URL: "https://idp.fictional.invalid/sso",
    UNC_SAML_SUBJECT_ATTRIBUTE: "subject-id", UNC_SAML_EMAIL_ATTRIBUTE: "mail", UNC_SAML_SP_PRIVATE_KEY: sp.privateKey,
    UNC_SAML_SP_CERT: sp.cert, UNC_SAML_IDP_CERT: idp.cert, AUTH_SECRET: "fictional-isolated-saml-session-secret-for-tests-only", AUTH_UNC_EMAIL_DOMAINS: "unc.edu" })) vi.stubEnv(key, value);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
const config = () => { const value = uncSamlConfig(); expect(value).not.toBeNull(); return value!; };
const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
type Overrides = { issuer?: string; audience?: string; recipient?: string; destination?: string; expired?: boolean; email?: string; subject?: string; duplicateMail?: boolean; multipleMailValues?: boolean; wrappedAssertion?: boolean };
function sign(xml: string, kind: "Assertion" | "Response", key: string, cert: string) {
  const signer = new SignedXml({ privateKey: key, publicCert: cert, signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256", canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#" });
  signer.addReference({ xpath: `/*[local-name()='${kind}']`, transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"], digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256" });
  signer.computeSignature(xml, { location: { reference: `/*[local-name()='${kind}']/*[local-name()='Issuer']`, action: "after" } });
  return signer.getSignedXml();
}
function response(config: UncSamlConfig, requestId: string, change: Overrides = {}) {
  const now = Date.now(), issued = new Date(now - (change.expired ? 600_000 : 5_000)).toISOString(), before = new Date(now - 610_000).toISOString(), expiry = new Date(now + (change.expired ? -300_000 : 120_000)).toISOString();
  const assertion = `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_${randomUUID()}" Version="2.0" IssueInstant="${issued}"><saml:Issuer>${escape(change.issuer ?? config.idpIssuer)}</saml:Issuer><saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:2.0:nameid-format:persistent">fictional-name-id</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData Recipient="${escape(change.recipient ?? config.callbackUrl)}" InResponseTo="${requestId}" NotOnOrAfter="${expiry}"/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="${before}" NotOnOrAfter="${expiry}"><saml:AudienceRestriction><saml:Audience>${escape(change.audience ?? config.entityId)}</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="${issued}" SessionIndex="fictional-session"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement><saml:AttributeStatement><saml:Attribute Name="subject-id"><saml:AttributeValue>${escape(change.subject ?? "stable-fictional-person")}</saml:AttributeValue></saml:Attribute><saml:Attribute Name="mail"><saml:AttributeValue>${escape(change.email ?? "faculty@unc.edu")}</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion>`;
  const ambiguous = change.duplicateMail ? assertion.replace("</saml:AttributeStatement>", '<saml:Attribute Name="mail"><saml:AttributeValue>other@unc.edu</saml:AttributeValue></saml:Attribute></saml:AttributeStatement>')
    : change.multipleMailValues ? assertion.replace("faculty@unc.edu</saml:AttributeValue>", "faculty@unc.edu</saml:AttributeValue><saml:AttributeValue>other@unc.edu</saml:AttributeValue>") : assertion;
  const signedAssertion = sign(ambiguous, "Assertion", idp.privateKey, idp.cert);
  const xml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_${randomUUID()}" Version="2.0" IssueInstant="${issued}" Destination="${escape(change.destination ?? config.callbackUrl)}" InResponseTo="${requestId}"><saml:Issuer>${escape(change.issuer ?? config.idpIssuer)}</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>${signedAssertion}</samlp:Response>`;
  return sign(change.wrappedAssertion ? xml.replace("<samlp:Status>", `<samlp:Extensions>${signedAssertion}</samlp:Extensions><samlp:Status>`) : xml, "Response", idp.privateKey, idp.cert);
}
async function challenge(change: Overrides = {}) {
  const conf = config(), login = await beginUncSamlLogin(conf), url = new URL(login.url);
  const request = inflateRawSync(Buffer.from(url.searchParams.get("SAMLRequest")!, "base64")).toString();
  const requestId = /\bID="([^"]+)"/.exec(request)![1], relay = url.searchParams.get("RelayState")!;
  const xml = response(conf, requestId, change);
  return { conf, login, relay, xml, encoded: Buffer.from(xml).toString("base64") };
}

describe("native UNC SAML preparation with signed fictional IdP responses", () => {
  it("removes private temporary key material even when certificate generation fails", () => {
    let directory = "";
    expect(() => certificate("fictional-cleanup-failure", (keyFile) => {
      directory = dirname(keyFile);
      if (process.platform !== "win32") expect(statSync(keyFile).mode & 0o777).toBe(0o600);
      throw new Error("Fictional OpenSSL failure.");
    })).toThrow("Fictional OpenSSL failure.");
    expect(directory).not.toBe(""); expect(existsSync(directory)).toBe(false);
  });
  it("keeps all endpoints and the provider unavailable until explicit approval and valid HTTPS configuration", async () => {
    vi.stubEnv("UNC_SAML_APPROVED", "false"); expect(uncSamlConfig()).toBeNull(); expect(metadataGet().status).toBe(404);
    expect((await loginPost(new Request(`${origin}/api/auth/unc-saml/login`, { method: "POST" }))).status).toBe(404);
    vi.stubEnv("UNC_SAML_APPROVED", "true"); vi.stubEnv("UNC_SAML_ORIGIN", "http://127.0.0.1:3024"); expect(uncSamlConfig()).toBeNull();
  });
  it("creates a signed request, binds a valid response to an explicit grant, encrypts a bounded session and rechecks revocation", async () => {
    const c = await challenge(); expect(new URL(c.login.url).searchParams.get("SigAlg")).toContain("rsa-sha256");
    const identity = await finishUncSamlLogin(c.conf, c.encoded, c.relay, c.login.nonce);
    expect(identity).toEqual({ provider: "unc-saml", subject: "stable-fictional-person", tenantId: issuer, email: "faculty@unc.edu" });
    expect(await authorizeUncSamlSignIn(identity)).toEqual(identity); expect(db.createGrant).not.toHaveBeenCalled();
    const token = await createUncSamlSession(identity, c.conf); expect(token).not.toContain(identity.email);
    expect(await verifyUncSamlSession(token, c.conf)).toEqual(identity); expect(await workspaceAccessForIdentity(identity)).toMatchObject({ role: "FACULTY" });
    db.grant!.active = false; expect(await workspaceAccessForIdentity(identity)).toBeNull();
  });
  for (const [name, change] of Object.entries({ issuer: { issuer: "https://attacker.invalid/idp" }, audience: { audience: "https://attacker.invalid/sp" }, recipient: { recipient: "https://attacker.invalid/acs" }, destination: { destination: "https://attacker.invalid/acs" }, expired: { expired: true } })) {
    it(`rejects a correctly signed response with wrong ${name}`, async () => { const c = await challenge(change); await expect(finishUncSamlLogin(c.conf, c.encoded, c.relay, c.login.nonce)).rejects.toThrow(); });
  }
  it("rejects signature tampering rather than trusting the email in posted XML", async () => {
    const c = await challenge(); const tampered = Buffer.from(c.xml.replace("faculty@unc.edu", "owner@unc.edu")).toString("base64");
    await expect(finishUncSamlLogin(c.conf, tampered, c.relay, c.login.nonce)).rejects.toThrow();
  });
  for (const ambiguity of ["duplicateMail", "multipleMailValues", "wrappedAssertion"] as const) {
    it(`rejects a signed identity with ${ambiguity}`, async () => {
      const c = await challenge({ [ambiguity]: true });
      await expect(finishUncSamlLogin(c.conf, c.encoded, c.relay, c.login.nonce)).rejects.toThrow();
    });
  }
  it("rejects another browser's nonce without consuming the pending login, then rejects reuse after success", async () => {
    const c = await challenge(); await expect(finishUncSamlLogin(c.conf, c.encoded, c.relay, "X".repeat(43))).rejects.toThrow();
    expect(await finishUncSamlLogin(c.conf, c.encoded, c.relay, c.login.nonce)).toMatchObject({ provider: "unc-saml" });
    await expect(finishUncSamlLogin(c.conf, c.encoded, c.relay, c.login.nonce)).rejects.toThrow();
  });
  it("admits only one concurrent copy and never one identity bound to another subject", async () => {
    const c = await challenge(); const results = await Promise.allSettled([finishUncSamlLogin(c.conf, c.encoded, c.relay, c.login.nonce), finishUncSamlLogin(c.conf, c.encoded, c.relay, c.login.nonce)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const identity = (results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<Awaited<ReturnType<typeof finishUncSamlLogin>>>).value;
    db.grant!.provider = "unc-saml"; db.grant!.providerSubject = "different"; db.grant!.providerTenantId = issuer;
    expect(await authorizeUncSamlSignIn(identity)).toBeNull();
  });
  it("rejects cross-origin login/logout and sets a Secure cross-site POST nonce only for its own origin", async () => {
    const path = `${origin}/api/auth/unc-saml/login`;
    expect((await loginPost(new Request(path, { method: "POST", headers: { Origin: "https://attacker.invalid" } }))).status).toBe(403);
    const accepted = await loginPost(new Request(path, { method: "POST", headers: { Origin: origin } }));
    expect(accepted.status).toBe(303); expect(accepted.cookies.get(UNC_SAML_NONCE_COOKIE)).toMatchObject({ httpOnly: true, secure: true, sameSite: "none", maxAge: 300 });
    expect((await logoutPost(new Request(`${origin}/api/auth/unc-saml/logout`, { method: "POST", headers: { Origin: "https://attacker.invalid" } }))).status).toBe(403); expect(db.signOut).not.toHaveBeenCalled();
    expect((await logoutPost(new Request(`${origin}/api/auth/unc-saml/logout`, { method: "POST", headers: { Origin: origin } }))).status).toBe(303); expect(db.signOut).toHaveBeenCalledWith({ redirect: false });
  });
  it("runs the real ACS handler, clears old Auth.js chunks and issues only a secure native cookie after grant approval", async () => {
    const c = await challenge();
    const accepted = await acsPost(new NextRequest(c.conf.callbackUrl, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", Cookie: `${UNC_SAML_NONCE_COOKIE}=${c.login.nonce}; __Secure-authjs.session-token.0=fictional-old` }, body: new URLSearchParams({ SAMLResponse: c.encoded, RelayState: c.relay }) }));
    expect(accepted.status).toBe(303); expect(accepted.cookies.get(UNC_SAML_COOKIE)?.value).toBeTruthy();
    expect(accepted.cookies.get("__Secure-authjs.session-token.0")?.value).toBe("");
    expect(accepted.cookies.get(UNC_SAML_COOKIE)).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", maxAge: 2700 });
    const denied = await challenge(); db.grant = null;
    const result = await acsPost(new NextRequest(denied.conf.callbackUrl, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", Cookie: `${UNC_SAML_NONCE_COOKIE}=${denied.login.nonce}` }, body: new URLSearchParams({ SAMLResponse: denied.encoded, RelayState: denied.relay }) }));
    expect(result.status).toBe(403); expect(result.cookies.get(UNC_SAML_COOKIE)).toBeUndefined(); expect(db.createGrant).not.toHaveBeenCalled();
  });
  it("bounds session lifetime, rejects tampering and deletes both native cookies on logout", async () => {
    const conf = config(), identity = { provider: "unc-saml" as const, subject: "stable-fictional-person", tenantId: issuer, email: "faculty@unc.edu" };
    const token = await createUncSamlSession(identity, conf);
    expect(await verifyUncSamlSession(token.slice(0, -5) + "wrong", conf)).toBeNull();
    expect(await verifyUncSamlSession(token, { ...conf, origin: "https://different.fictional.invalid" })).toBeNull();
    db.cookies.set(UNC_SAML_COOKIE, token); expect(await readUncSamlSession()).toMatchObject({ present: true, identity });
    await clearUncSamlSession(); expect(db.setCookie).toHaveBeenCalledWith(UNC_SAML_COOKIE, "", expect.objectContaining({ maxAge: 0, secure: true })); expect(db.setCookie).toHaveBeenCalledWith(UNC_SAML_NONCE_COOKIE, "", expect.objectContaining({ maxAge: 0, secure: true }));
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + (UNC_SAML_SESSION_SECONDS + 1) * 1000);
    expect(await verifyUncSamlSession(token, conf)).toBeNull();
  });
  it("publishes public metadata with exact ACS and entity, never the SP private key", () => {
    const conf = config(), xml = uncSamlMetadata(conf); expect(xml).toContain(conf.callbackUrl); expect(xml).toContain(conf.entityId); expect(xml).toContain('AuthnRequestsSigned="true"'); expect(xml).not.toContain("PRIVATE KEY");
  });
  it("prepares proposed public metadata before approval without IdP configuration, private keys or enabling login", () => {
    vi.stubEnv("UNC_SAML_APPROVED", "false"); vi.stubEnv("UNC_SAML_IDP_CERT", ""); vi.stubEnv("UNC_SAML_SP_PRIVATE_KEY", "");
    const xml = proposedUncSamlMetadata({ origin, entityId: `${origin}/metadata`, publicCert: sp.cert });
    expect(xml).toContain(`${origin}/api/auth/unc-saml/acs`); expect(xml).toContain('AuthnRequestsSigned="true"'); expect(xml).toContain('use="signing"');
    expect(xml).not.toContain("PRIVATE KEY"); expect(uncSamlConfig()).toBeNull(); expect(metadataGet().status).toBe(404);
  });
});
