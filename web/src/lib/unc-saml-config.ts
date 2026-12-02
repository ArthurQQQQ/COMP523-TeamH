import { createPrivateKey, createPublicKey, X509Certificate } from "node:crypto";

export const UNC_SAML_PATH = "/api/auth/unc-saml";
export const UNC_SAML_REQUEST_MS = 5 * 60_000;
export const UNC_SAML_SESSION_SECONDS = 45 * 60;
export const UNC_SAML_COOKIE = "__Host-comp523-unc-session";
export const UNC_SAML_NONCE_COOKIE = "__Host-comp523-unc-request";

export interface UncSamlConfig {
  origin: string;
  entityId: string;
  callbackUrl: string;
  idpIssuer: string;
  entryPoint: string;
  idpCert: string;
  privateKey: string;
  publicCert: string;
  subjectAttribute: string;
  emailAttribute: string;
  secret: string;
}

function https(value: string | undefined): URL | null {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" && !url.username && !url.password && !url.hash ? url : null;
  } catch { return null; }
}
function entity(value: string | undefined): string | null {
  if (!value || value.length > 200 || value.trim() !== value) return null;
  if (value.startsWith("urn:") && /^urn:[a-zA-Z0-9][^\s<>]+$/.test(value)) return value;
  return https(value)?.href === value ? value : null;
}

/** Nothing defaults to a guessed UNC endpoint. IAM approval and complete host configuration are explicit. */
export function uncSamlConfig(): UncSamlConfig | null {
  if (process.env.UNC_SAML_ENABLED !== "true" || process.env.UNC_SAML_APPROVED !== "true") return null;
  try {
    const origin = https(process.env.UNC_SAML_ORIGIN);
    const entityId = entity(process.env.UNC_SAML_SP_ENTITY_ID), idpIssuer = entity(process.env.UNC_SAML_IDP_ISSUER);
    const entryPoint = https(process.env.UNC_SAML_IDP_SSO_URL);
    const subjectAttribute = process.env.UNC_SAML_SUBJECT_ATTRIBUTE?.trim();
    const emailAttribute = process.env.UNC_SAML_EMAIL_ATTRIBUTE?.trim();
    const secret = process.env.AUTH_SECRET;
    if (!origin || origin.href !== `${origin.origin}/` || !entityId || !idpIssuer || !entryPoint || !subjectAttribute || !emailAttribute ||
        subjectAttribute.length > 200 || emailAttribute.length > 200 || !secret || secret.length < 32) return null;
    const privateKey = process.env.UNC_SAML_SP_PRIVATE_KEY?.replaceAll("\\n", "\n") ?? "";
    const publicCert = process.env.UNC_SAML_SP_CERT?.replaceAll("\\n", "\n") ?? "";
    const idpCert = process.env.UNC_SAML_IDP_CERT?.replaceAll("\\n", "\n") ?? "";
    const privateObject = createPrivateKey(privateKey), certificate = new X509Certificate(publicCert), idpCertificate = new X509Certificate(idpCert);
    const publicObject = createPublicKey(privateObject);
    if (privateObject.asymmetricKeyType !== "rsa" || (privateObject.asymmetricKeyDetails?.modulusLength ?? 0) < 2048 ||
        !certificate.publicKey.export({ type: "spki", format: "der" }).equals(publicObject.export({ type: "spki", format: "der" })) ||
        idpCertificate.publicKey.asymmetricKeyType !== "rsa" || (idpCertificate.publicKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) return null;
    for (const cert of [certificate, idpCertificate]) {
      if (Date.parse(cert.validFrom) > Date.now() || Date.parse(cert.validTo) <= Date.now()) return null;
    }
    return { origin: origin.origin, entityId, callbackUrl: `${origin.origin}${UNC_SAML_PATH}/acs`, idpIssuer,
      entryPoint: entryPoint.href, idpCert, privateKey, publicCert, subjectAttribute, emailAttribute, secret };
  } catch { return null; }
}

export function uncSamlSameOrigin(request: Request, config: UncSamlConfig): boolean {
  try { return new URL(request.url).origin === config.origin && request.headers.get("origin") === config.origin && request.headers.get("sec-fetch-site") !== "cross-site"; }
  catch { return false; }
}
