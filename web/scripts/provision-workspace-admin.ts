import { PrismaClient } from "@prisma/client";
import { administratorProvisionDescription, administratorProvisionInput, ProvisioningError } from "./workspace-admin-input";

// Operator-only first-admin provisioning. This is not public registration or a credential issuer.
// Review the approved directory object/tenant or IAM-confirmed SAML subject/issuer before applying.
async function main() {
  const input = administratorProvisionInput(process.argv.slice(2));
  const { email, provider, providerSubject, providerTenantId, apply } = input;
  const description = administratorProvisionDescription(input);
  if (!apply) { console.log(JSON.stringify(description, null, 2)); return; }
  const db = new PrismaClient();
  try {
    await db.$transaction(async (tx) => {
      if (await tx.emailAccessGrant.count({ where: { role: "ADMIN", active: true } })) throw new ProvisioningError("An administrator already exists. Use the authenticated account administration interface instead.");
      const existing = await tx.emailAccessGrant.findUnique({ where: { email } });
      if (existing) throw new ProvisioningError("This email already has an access record. An operator must review its existing binding; this command will not overwrite it.");
      const data = { email, role: "ADMIN" as const, active: true, provider, providerSubject, providerTenantId, createdBy: "operator:first-admin", updatedBy: "operator:first-admin" };
      const grant = await tx.emailAccessGrant.create({ data });
      await tx.accessAudit.create({ data: { actorEmail: "operator:first-admin", action: "FIRST_ADMIN_PROVISIONED", targetEmail: email, details: { grantId: grant.id, role: "ADMIN", provider, tenantId: providerTenantId } } });
    }, { isolationLevel: "Serializable" });
    console.log(JSON.stringify(description, null, 2));
  } finally { await db.$disconnect(); }
}

main().catch((error: unknown) => {
  console.error(error instanceof ProvisioningError ? error.message : "The first administrator could not be provisioned. Check the approved configuration and existing records.");
  process.exitCode = 1;
});
