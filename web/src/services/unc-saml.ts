import { randomBytes, timingSafeEqual } from "node:crypto";
import { DOMParser } from "@xmldom/xmldom";
import { SAML, ValidateInResponseTo, type Profile } from "@node-saml/node-saml";
import { prisma } from "@/lib/prisma";
import { normalizedEmail, type WorkspaceIdentity } from "@/lib/workspace-identity";
import { UNC_SAML_REQUEST_MS, type UncSamlConfig } from "@/lib/unc-saml-config";
import { consumeSamlState, samlCache, samlDigest, samlStateKey, saveSamlState } from "./unc-saml-store";

const ASSERTION = "urn:oasis:names:tc:SAML:2.0:assertion", PROTOCOL = "urn:oasis:names:tc:SAML:2.0:protocol";
const DS = "http://www.w3.org/2000/09/xmldsig#";
const BEARER = "urn:oasis:names:tc:SAML:2.0:cm:bearer";
const SHA256 = "http://www.w3.org/2001/04/xmlenc#sha256";
const RSA256 = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
const MAX_XML = 256 * 1024;

function fail(): never { throw new Error("University sign-in could not be verified."); }
function children(element: Element, namespace: string, name: string): Element[] {
  return Array.from(element.childNodes).filter((node): node is Element => node.nodeType === 1 && (node as Element).namespaceURI === namespace && (node as Element).localName === name);
}
function one(element: Element, namespace: string, name: string): Element {
  const nodes = children(element, namespace, name); if (nodes.length !== 1) return fail(); return nodes[0];
}
function text(element: Element, trim = true): string {
  if (Array.from(element.childNodes).some((node) => node.nodeType === 1)) return fail();
  return trim ? element.textContent?.trim() ?? "" : element.textContent ?? "";
}
function parse(xml: string): Element {
  if (!xml || Buffer.byteLength(xml) > MAX_XML || /<!DOCTYPE|<!ENTITY/i.test(xml)) return fail();
  const document = new DOMParser({ errorHandler: { warning: fail, error: fail, fatalError: fail } }).parseFromString(xml, "application/xml");
  if (!document?.documentElement) return fail();
  return document.documentElement;
}
function signatureAlgorithms(element: Element) {
  const signedInfo = one(one(element, DS, "Signature"), DS, "SignedInfo");
  if (one(signedInfo, DS, "SignatureMethod").getAttribute("Algorithm") !== RSA256) fail();
  const references = children(signedInfo, DS, "Reference");
  if (references.length !== 1 || references[0].getAttribute("URI") !== `#${element.getAttribute("ID")}` ||
      one(references[0], DS, "DigestMethod").getAttribute("Algorithm") !== SHA256) fail();
}
function instant(value: string | null): number {
  if (!value || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return fail();
  const date = Date.parse(value); if (!Number.isFinite(date)) return fail(); return date;
}

/** The library authenticates signatures first; this additionally enforces5.2.0's future Recipient/Destination rules. */
export function verifiedSamlIdentity(profile: Profile, responseXml: string, requestId: string, config: UncSamlConfig): WorkspaceIdentity {
  const assertionXml = profile.getAssertionXml?.(); if (!assertionXml) return fail();
  const response = parse(responseXml), assertion = parse(assertionXml), now = Date.now();
  if (response.namespaceURI !== PROTOCOL || response.localName !== "Response" || assertion.namespaceURI !== ASSERTION || assertion.localName !== "Assertion" ||
      response.getAttribute("Destination") !== config.callbackUrl || response.getAttribute("InResponseTo") !== requestId || profile.inResponseTo !== requestId ||
      text(one(response, ASSERTION, "Issuer")) !== config.idpIssuer || text(one(assertion, ASSERTION, "Issuer")) !== config.idpIssuer) fail();
  // Both signatures were required by Node-SAML; do not accept weaker incoming signature algorithms.
  signatureAlgorithms(response); signatureAlgorithms(assertion);
  const issuedAt = instant(assertion.getAttribute("IssueInstant"));
  if (issuedAt > now + 30_000 || issuedAt + 180_000 <= now) fail();
  const conditions = one(assertion, ASSERTION, "Conditions");
  if (instant(conditions.getAttribute("NotBefore")) > now + 30_000 || instant(conditions.getAttribute("NotOnOrAfter")) <= now) fail();
  const subject = one(assertion, ASSERTION, "Subject");
  const confirmations = children(subject, ASSERTION, "SubjectConfirmation");
  const validConfirmation = confirmations.some((confirmation) => {
    if (confirmation.getAttribute("Method") !== BEARER) return false;
    const data = one(confirmation, ASSERTION, "SubjectConfirmationData");
    return data.getAttribute("Recipient") === config.callbackUrl && data.getAttribute("InResponseTo") === requestId &&
      instant(data.getAttribute("NotOnOrAfter")) > now && (!data.hasAttribute("NotBefore") || instant(data.getAttribute("NotBefore")) <= now + 30_000);
  });
  if (!validConfirmation) fail();
  const restrictions = children(conditions, ASSERTION, "AudienceRestriction");
  if (!restrictions.length || restrictions.some((restriction) => !children(restriction, ASSERTION, "Audience").some((audience) => text(audience) === config.entityId))) fail();
  const attribute = (name: string): string => {
    if (name === "NameID") {
      const identifier = one(subject, ASSERTION, "NameID");
      if (identifier.getAttribute("Format") !== "urn:oasis:names:tc:SAML:2.0:nameid-format:persistent") return fail();
      return text(identifier, false);
    }
    const matches = children(assertion, ASSERTION, "AttributeStatement").flatMap((statement) => children(statement, ASSERTION, "Attribute")).filter((node) => node.getAttribute("Name") === name);
    if (matches.length !== 1) return fail();
    return text(one(matches[0], ASSERTION, "AttributeValue"), false);
  };
  const stableSubject = attribute(config.subjectAttribute), email = normalizedEmail(attribute(config.emailAttribute));
  if (!stableSubject || stableSubject !== stableSubject.trim() || stableSubject.length > 200 || !email) return fail();
  return { provider: "unc-saml", subject: stableSubject, tenantId: config.idpIssuer, email };
}

export function createUncSamlClient(config: UncSamlConfig, requestId?: string): SAML {
  return new SAML({ callbackUrl: config.callbackUrl, issuer: config.entityId, audience: config.entityId,
    idpIssuer: config.idpIssuer, entryPoint: config.entryPoint, idpCert: config.idpCert,
    privateKey: config.privateKey, publicCert: config.publicCert, signatureAlgorithm: "sha256", digestAlgorithm: "sha256",
    wantAssertionsSigned: true, wantAuthnResponseSigned: true, validateInResponseTo: ValidateInResponseTo.always,
    rejectReplayedAssertions: true, cacheProvider: samlCache(config.idpIssuer), requestIdExpirationPeriodMs: UNC_SAML_REQUEST_MS,
    acceptedClockSkewMs: 30_000, maxAssertionAgeMs: 180_000, disableRequestedAuthnContext: true,
    identifierFormat: config.subjectAttribute === "NameID" ? "urn:oasis:names:tc:SAML:2.0:nameid-format:persistent" : null,
    ...(requestId ? { generateUniqueId: () => requestId } : {}), signMetadata: true });
}

export async function beginUncSamlLogin(config: UncSamlConfig) {
  await prisma.samlTransientState.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  const requestId = `_${randomBytes(24).toString("hex")}`, relay = randomBytes(32).toString("base64url"), nonce = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + UNC_SAML_REQUEST_MS);
  if (!await saveSamlState(samlStateKey("relay", config.idpIssuer, relay), JSON.stringify({ nonce: samlDigest(nonce), requestId }), expiresAt)) fail();
  const url = await createUncSamlClient(config, requestId).getAuthorizeUrlAsync(relay, {});
  return { url, nonce };
}

export async function finishUncSamlLogin(config: UncSamlConfig, encoded: string, relay: string, nonce: string): Promise<WorkspaceIdentity> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(relay) || !/^[A-Za-z0-9_-]{43}$/.test(nonce) || encoded.length > MAX_XML * 2 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded)) return fail();
  const key = samlStateKey("relay", config.idpIssuer, relay);
  // A missing or wrong browser nonce must not consume another browser's pending login.
  const pending = await prisma.samlTransientState.findUnique({ where: { key } });
  if (!pending || pending.expiresAt.getTime() <= Date.now()) return fail();
  const state = JSON.parse(pending.value) as { nonce: string; requestId: string };
  const expected = Buffer.from(state.nonce, "hex"), actual = Buffer.from(samlDigest(nonce), "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual) || !await consumeSamlState(key)) return fail();
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(encoded, "base64"));
  parse(xml); // Reject DTDs/entities and oversized/malformed XML before the signature library sees it.
  const { profile, loggedOut } = await createUncSamlClient(config).validatePostResponseAsync({ SAMLResponse: encoded });
  if (!profile || loggedOut) return fail();
  return verifiedSamlIdentity(profile, xml, state.requestId, config);
}

export function uncSamlMetadata(config: UncSamlConfig): string {
  return createUncSamlClient(config).generateServiceProviderMetadata(null, config.publicCert);
}
