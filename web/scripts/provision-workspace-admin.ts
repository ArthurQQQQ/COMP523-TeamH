import { PrismaClient } from "@prisma/client";
import { configuredEntraTenant, DIRECTORY_GUID, institutionEmail, normalizedEmail } from "../src/lib/workspace-identity";

// Operator-only first-admin provisioning. This is not public registration or a credential issuer.
// Review the approved university directory's object ID and tenant ID before applying.
const args = process.argv.slice(2);
const option = (name: string) => { const index = args.indexOf(name); return index < 0 ? null : args[index + 1] ?? null; };
const email = normalizedEmail(option("--email"));
const objectId = option("--object-id")?.toLowerCase();
const tenantId = configuredEntraTenant();
const apply = args.includes("--apply");
class ProvisioningError extends Error {}

async function main() {
  if (!email || !institutionEmail(email) || !objectId || !DIRECTORY_GUID.test(objectId) || !tenantId || !process.env.DATABASE_URL) {
    throw new ProvisioningError("Set the approved DATABASE_URL, AUTH_UNC_EMAIL_DOMAINS and single-tenant AUTH_MICROSOFT_ENTRA_ID_ISSUER. Supply --email and the university-confirmed --object-id. Omit --apply to review first.");
  }
  const db = new PrismaClient();
  try {
    const description = { email, role: "ADMIN", provider: "microsoft-entra-id", directoryObjectId: objectId, tenantId, operation: apply ? "apply first administrator" : "review only; no records changed" };
    if (!apply) { console.log(JSON.stringify(description, null, 2)); return; }
    await db.$transaction(async (tx) => {
      if (await tx.emailAccessGrant.count({ where: { role: "ADMIN", active: true } })) throw new ProvisioningError("An administrator already exists. Use the authenticated account administration interface instead.");
      const existing = await tx.emailAccessGrant.findUnique({ where: { email } });
      if (existing) throw new ProvisioningError("This email already has an access record. An operator must review its existing binding; this command will not overwrite it.");
      const data = { email, role: "ADMIN" as const, active: true, provider: "microsoft-entra-id", providerSubject: objectId, providerTenantId: tenantId, createdBy: "operator:first-admin", updatedBy: "operator:first-admin" };
      const grant = await tx.emailAccessGrant.create({ data });
      await tx.accessAudit.create({ data: { actorEmail: "operator:first-admin", action: "FIRST_ADMIN_PROVISIONED", targetEmail: email, details: { grantId: grant.id, role: "ADMIN", provider: "microsoft-entra-id", tenantId } } });
    }, { isolationLevel: "Serializable" });
    console.log(JSON.stringify(description, null, 2));
  } finally { await db.$disconnect(); }
}

main().catch((error: unknown) => {
  console.error(error instanceof ProvisioningError ? error.message : "The first administrator could not be provisioned. Check the approved configuration and existing records.");
  process.exitCode = 1;
});
