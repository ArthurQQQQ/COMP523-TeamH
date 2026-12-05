import { createHash } from "node:crypto";
import { configuredEntraTenant, DIRECTORY_GUID, institutionEmail, normalizedEmail } from "../src/lib/workspace-identity";

export class ProvisioningError extends Error {}
export interface AdministratorProvision {
  email: string;
  provider: "microsoft-entra-id" | "unc-saml";
  providerSubject: string;
  providerTenantId: string;
  apply: boolean;
}

export function administratorProvisionInput(args: string[]): AdministratorProvision {
  const options = new Map<string, string>(); let apply = false;
  for (let index = 0; index < args.length; index++) {
    const name = args[index];
    if (name === "--apply" && !apply) { apply = true; continue; }
    if (!["--email", "--provider", "--object-id", "--subject"].includes(name) || options.has(name) || !args[index + 1] || args[index + 1].startsWith("--")) {
      throw new ProvisioningError("Use --email, optional --provider microsoft-entra-id|unc-saml, the confirmed identity argument, and optional --apply once each.");
    }
    options.set(name, args[++index]);
  }
  const email = normalizedEmail(options.get("--email")), provider = options.get("--provider") ?? "microsoft-entra-id";
  if (!email || !institutionEmail(email) || !process.env.DATABASE_URL) throw new ProvisioningError("Set the approved DATABASE_URL and institution email domains, and supply --email. Omit --apply to review without database access.");
  if (provider === "microsoft-entra-id") {
    const objectId = options.get("--object-id")?.toLowerCase(), tenantId = configuredEntraTenant();
    if (!objectId || !DIRECTORY_GUID.test(objectId) || !tenantId || options.has("--subject")) throw new ProvisioningError("Entra provisioning requires the approved single-tenant AUTH_MICROSOFT_ENTRA_ID_ISSUER and university-confirmed --object-id.");
    return { email, provider, providerSubject: objectId, providerTenantId: tenantId, apply };
  }
  if (provider !== "unc-saml") throw new ProvisioningError("Choose microsoft-entra-id or unc-saml explicitly.");
  const subject = options.get("--subject"), issuer = process.env.UNC_SAML_IDP_ISSUER;
  if (!subject || subject !== subject.trim() || subject.length > 200 || /[\u0000-\u001f\u007f]/.test(subject) || options.has("--object-id") || !issuer || issuer.length > 200) {
    throw new ProvisioningError("SAML provisioning requires an explicit IAM-confirmed --subject and UNC_SAML_IDP_ISSUER. No subject is inferred from email or ONYEN.");
  }
  try {
    const url = new URL(issuer);
    if (!["https:", "urn:"].includes(url.protocol) || url.username || url.password || url.hash || /\s/.test(issuer) || url.href !== issuer) throw new Error();
  } catch { throw new ProvisioningError("UNC_SAML_IDP_ISSUER must exactly match the approved HTTPS or URN identity-provider entity ID."); }
  return { email, provider, providerSubject: subject, providerTenantId: issuer, apply };
}

export function administratorProvisionDescription(input: AdministratorProvision) {
  return { email: input.email, role: "ADMIN", provider: input.provider,
    ...(input.provider === "unc-saml"
      ? { confirmedSubjectConfigured: true, subjectFingerprint: `sha256:${createHash("sha256").update(input.providerSubject).digest("hex").slice(0, 12)}`, idpIssuer: input.providerTenantId }
      : { directoryObjectId: input.providerSubject, tenantId: input.providerTenantId }),
    operation: input.apply ? "apply first administrator" : "review only; no records changed" };
}
