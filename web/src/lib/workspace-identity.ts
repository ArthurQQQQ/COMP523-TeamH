/** Identity facts come only from an Auth.js-validated provider response, never a request body. */
export type WorkspaceIdentity = { provider: "google" | "microsoft-entra-id" | "unc-saml"; subject: string; tenantId: string | null; email: string };
export const DIRECTORY_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizedEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** Exact approved domains only; a school/unit label never grants a domain or role. */
export function institutionEmail(email: string): boolean {
  const domains = (process.env.AUTH_UNC_EMAIL_DOMAINS ?? "unc.edu").split(",").map((value) => value.trim().toLowerCase()).filter((value) => /^[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z]{2,}$/.test(value));
  const canonical = normalizedEmail(email);
  return Boolean(canonical && domains.includes(canonical.slice(canonical.lastIndexOf("@") + 1)));
}

export function bootstrapAdministrator(email: string): boolean {
  const canonical = normalizedEmail(email);
  return Boolean(canonical && (process.env.ADMIN_EMAILS ?? "").split(",").map(normalizedEmail).includes(canonical));
}

export function configuredEntraTenant(): string | null {
  const issuer = process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER?.replace(/\/$/, "");
  const match = /^https:\/\/login\.microsoftonline\.com\/([0-9a-f-]+)\/v2\.0$/i.exec(issuer ?? "");
  return match && DIRECTORY_GUID.test(match[1]) ? match[1].toLowerCase() : null;
}

export function googleIdentity(profile: unknown, providerAccountId: string): WorkspaceIdentity | null {
  if (!profile || typeof profile !== "object") return null;
  const record = profile as Record<string, unknown>;
  const email = normalizedEmail(record.email);
  if (record.email_verified !== true || typeof record.sub !== "string" || record.sub !== providerAccountId || !email) return null;
  return { provider: "google", subject: record.sub, tenantId: null, email };
}

/** Entra emails are display claims. Authorization instead uses an administrator-prebound oid + tid. */
export function entraDirectoryIdentity(profile: unknown): { subject: string; tenantId: string } | null {
  if (!profile || typeof profile !== "object") return null;
  const record = profile as Record<string, unknown>;
  const tenantId = configuredEntraTenant();
  const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;
  if (!tenantId || typeof record.oid !== "string" || !DIRECTORY_GUID.test(record.oid) ||
    typeof record.tid !== "string" || record.tid.toLowerCase() !== tenantId ||
    typeof record.iss !== "string" || record.iss.replace(/\/$/, "").toLowerCase() !== issuer || record.acct === 1) return null;
  return { subject: record.oid.toLowerCase(), tenantId };
}

export function parseWorkspaceIdentity(value: unknown): WorkspaceIdentity | null {
  if (!value || typeof value !== "object") return null;
  const identity = value as Partial<WorkspaceIdentity>;
  const email = normalizedEmail(identity.email);
  if (!email || typeof identity.subject !== "string" || !identity.subject || identity.subject.length > 200) return null;
  if (identity.provider === "google" && identity.tenantId === null) return { provider: identity.provider, subject: identity.subject, tenantId: null, email };
  if (identity.provider === "microsoft-entra-id" && typeof identity.tenantId === "string" && DIRECTORY_GUID.test(identity.tenantId) && DIRECTORY_GUID.test(identity.subject)) {
    return { provider: identity.provider, subject: identity.subject.toLowerCase(), tenantId: identity.tenantId.toLowerCase(), email };
  }
  if (identity.provider === "unc-saml" && typeof identity.tenantId === "string" && identity.tenantId.length <= 200 &&
      (/^https:\/\/[^\s<>]+$/.test(identity.tenantId) || /^urn:[^\s<>]+$/.test(identity.tenantId))) {
    return { provider: identity.provider, subject: identity.subject, tenantId: identity.tenantId, email };
  }
  return null;
}
