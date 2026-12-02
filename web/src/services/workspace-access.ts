import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { bootstrapAdministrator, DIRECTORY_GUID, entraDirectoryIdentity, googleIdentity, institutionEmail, normalizedEmail, type WorkspaceIdentity } from "@/lib/workspace-identity";
import { ServiceError } from "./errors";

export type WorkspaceRole = "VIEWER" | "FACULTY" | "SCHEDULER" | "ADMIN";
export type WorkspaceAccess = { email: string; role: WorkspaceRole; unitId: string | null; instructorId: string | null; unit: { id: string; name: string; school: string | null } | null; source: "grant" | "development" };
const identifier = z.string().trim().min(1).max(160);
const nullableText = z.string().trim().max(160).nullable().optional();
export const AccessChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unit"), id: identifier.optional(), name: identifier, school: nullableText, active: z.boolean() }).strict(),
  z.object({ kind: z.literal("grant"), id: identifier.optional(), email: z.string().email().max(254), role: z.enum(["VIEWER", "FACULTY", "SCHEDULER", "ADMIN"]), unitId: identifier.nullable(), instructorId: identifier.nullable(), active: z.boolean(), provider: z.enum(["google", "microsoft-entra-id", "unc-saml"]).nullable().optional(), providerSubject: z.string().trim().min(1).max(200).nullable().optional(), providerTenantId: z.string().trim().max(200).nullable().optional() }).strict(),
]);
const grantInclude = { unit: true, instructor: { select: { id: true, name: true, email: true } } } as const;

/** Re-read the active grant on every request. Role and unit status are never cached in a JWT. */
export async function workspaceAccessForIdentity(identity: WorkspaceIdentity): Promise<WorkspaceAccess | null> {
  const grant = await prisma.emailAccessGrant.findUnique({ where: { email: identity.email }, include: { unit: true } });
  if (!grant?.active || (grant.unit && !grant.unit.active) || (!institutionEmail(grant.email) && !bootstrapAdministrator(grant.email)) ||
    grant.provider !== identity.provider || grant.providerSubject !== identity.subject || grant.providerTenantId !== identity.tenantId) return null;
  return { email: grant.email, role: grant.role, unitId: grant.unitId, instructorId: grant.instructorId, unit: grant.unit ? { id: grant.unit.id, name: grant.unit.name, school: grant.unit.school } : null, source: "grant" };
}

/** Bind verified Google subjects once; Microsoft identities must already be confirmed in the directory. */
export async function authorizeWorkspaceSignIn(account: { provider: string; providerAccountId: string }, profile: unknown): Promise<WorkspaceIdentity | null> {
  const google = account.provider === "google" ? googleIdentity(profile, account.providerAccountId) : null;
  const directory = account.provider === "microsoft-entra-id" ? entraDirectoryIdentity(profile) : null;
  if (!google && !directory) return null;
  if (directory && (!profile || typeof profile !== "object" || !("sub" in profile) || profile.sub !== account.providerAccountId)) return null;
  return prisma.$transaction(async (tx) => {
    let grant = google
      ? await tx.emailAccessGrant.findUnique({ where: { email: google.email }, include: { unit: true } })
      : await tx.emailAccessGrant.findFirst({ where: { provider: "microsoft-entra-id", providerSubject: directory!.subject, providerTenantId: directory!.tenantId }, include: { unit: true } });
    if (!grant && google && bootstrapAdministrator(google.email)) {
      grant = await tx.emailAccessGrant.create({ data: { email: google.email, role: "ADMIN", createdBy: "bootstrap-config", updatedBy: "bootstrap-config" }, include: { unit: true } });
      await tx.accessAudit.create({ data: { actorEmail: google.email, action: "BOOTSTRAP_ADMIN", targetEmail: google.email, details: { role: "ADMIN" } } });
    }
    if (!grant?.active || (grant.unit && !grant.unit.active) || (!institutionEmail(grant.email) && !bootstrapAdministrator(grant.email))) return null;
    const identity: WorkspaceIdentity = google ?? { provider: "microsoft-entra-id", subject: directory!.subject, tenantId: directory!.tenantId, email: grant.email };
    if (grant.provider === null && google) {
      const alreadyBound = await tx.emailAccessGrant.findFirst({ where: { id: { not: grant.id }, provider: identity.provider, providerSubject: identity.subject } });
      if (alreadyBound) return null;
      const claimed = await tx.emailAccessGrant.updateMany({ where: { id: grant.id, provider: null, providerSubject: null, providerTenantId: null }, data: { provider: identity.provider, providerSubject: identity.subject, providerTenantId: null } });
      if (claimed.count !== 1) return null;
      await tx.accessAudit.create({ data: { actorEmail: grant.email, action: "IDENTITY_BOUND", targetEmail: grant.email, details: { provider: identity.provider } } });
    } else if (grant.provider !== identity.provider || grant.providerSubject !== identity.subject || grant.providerTenantId !== identity.tenantId) return null;
    const signedInAt = new Date();
    await tx.emailAccessGrant.update({ where: { id: grant.id }, data: { firstSignedInAt: grant.firstSignedInAt ?? signedInAt, lastSignedInAt: signedInAt } });
    return identity;
  }, { isolationLevel: "Serializable" });
}

/** Called only after strict SAML validation. An explicit active email grant is required; no SAML bootstrap. */
export async function authorizeUncSamlSignIn(identity: WorkspaceIdentity): Promise<WorkspaceIdentity | null> {
  if (identity.provider !== "unc-saml" || !identity.tenantId || !institutionEmail(identity.email)) return null;
  return prisma.$transaction(async (tx) => {
    const grant = await tx.emailAccessGrant.findUnique({ where: { email: identity.email }, include: { unit: true } });
    if (!grant?.active || (grant.unit && !grant.unit.active)) return null;
    if (grant.provider === null && grant.providerSubject === null && grant.providerTenantId === null) {
      const bound = await tx.emailAccessGrant.findFirst({ where: { provider: identity.provider, providerSubject: identity.subject, providerTenantId: identity.tenantId } });
      if (bound) return null;
      const claimed = await tx.emailAccessGrant.updateMany({ where: { id: grant.id, provider: null, providerSubject: null, providerTenantId: null },
        data: { provider: identity.provider, providerSubject: identity.subject, providerTenantId: identity.tenantId } });
      if (claimed.count !== 1) return null;
      await tx.accessAudit.create({ data: { actorEmail: grant.email, action: "IDENTITY_BOUND", targetEmail: grant.email, details: { provider: identity.provider } } });
    } else if (grant.provider !== identity.provider || grant.providerSubject !== identity.subject || grant.providerTenantId !== identity.tenantId) return null;
    const signedInAt = new Date();
    await tx.emailAccessGrant.update({ where: { id: grant.id }, data: { firstSignedInAt: grant.firstSignedInAt ?? signedInAt, lastSignedInAt: signedInAt } });
    return identity;
  }, { isolationLevel: "Serializable" });
}

export async function listWorkspaceAccess() {
  const [units, grants, instructors, audit] = await Promise.all([
    prisma.workspaceUnit.findMany({ orderBy: [{ school: "asc" }, { name: "asc" }], take: 501 }),
    prisma.emailAccessGrant.findMany({ include: grantInclude, orderBy: { email: "asc" }, take: 501 }),
    prisma.instructorProfile.findMany({ select: { id: true, name: true, email: true }, orderBy: { name: "asc" }, take: 501 }),
    prisma.accessAudit.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  return { units: units.slice(0, 500), grants: grants.slice(0, 500), instructors: instructors.slice(0, 500), audit, truncated: { units: units.length > 500, grants: grants.length > 500, instructors: instructors.length > 500 }, limits: { units: 500, grants: 500, instructors: 500, audit: 100 } };
}

/** The caller is a freshly authorized ADMIN; request data can never choose the audit actor. */
export async function changeWorkspaceAccess(input: unknown, actorEmail: string) {
  const parsed = AccessChange.safeParse(input);
  if (!parsed.success) throw new ServiceError("Check the email, role, unit and directory identity fields.", 400);
  const body = parsed.data;
  return prisma.$transaction(async (tx) => {
    if (body.kind === "unit") {
      if (body.id && !body.active) {
        const actorGrant = await tx.emailAccessGrant.findUnique({ where: { email: actorEmail } });
        if (actorGrant?.unitId === body.id) throw new ServiceError("You cannot deactivate your own assigned unit. Ask another administrator.", 409);
      }
      const data = { name: body.name, school: body.school || null, active: body.active };
      const unit = body.id ? await tx.workspaceUnit.update({ where: { id: body.id }, data }) : await tx.workspaceUnit.create({ data });
      await tx.accessAudit.create({ data: { actorEmail, action: body.id ? "UNIT_UPDATED" : "UNIT_CREATED", details: { unitId: unit.id, ...data } } });
      return unit;
    }
    const email = normalizedEmail(body.email)!;
    if (!institutionEmail(email) && !bootstrapAdministrator(email)) throw new ServiceError("Use an email in an explicitly configured UNC domain.", 400);
    const existing = body.id ? await tx.emailAccessGrant.findUnique({ where: { id: body.id } }) : await tx.emailAccessGrant.findUnique({ where: { email } });
    if (body.id && !existing) throw new ServiceError("This access record no longer exists. Reload the account list.", 404);
    if (existing && existing.email !== email) throw new ServiceError("An account email cannot be changed. Create a separate access record.", 409);
    if (email === actorEmail && (!body.active || body.role !== "ADMIN")) throw new ServiceError("You cannot revoke or downgrade your own administrator access.", 409);
    if (body.unitId) {
      const unit = await tx.workspaceUnit.findUnique({ where: { id: body.unitId } });
      if (!unit || (body.active && !unit.active)) throw new ServiceError("Choose an active recorded unit.", 400);
    }
    if (body.instructorId && !(await tx.instructorProfile.findUnique({ where: { id: body.instructorId } }))) throw new ServiceError("Choose a recorded instructor profile.", 400);
    if (existing?.active && existing.role === "ADMIN" && (!body.active || body.role !== "ADMIN")) {
      const remaining = await tx.emailAccessGrant.count({ where: { id: { not: existing.id }, role: "ADMIN", active: true, OR: [{ unitId: null }, { unit: { active: true } }] } });
      if (!remaining) throw new ServiceError("Keep at least one active administrator before changing this account.", 409);
    }
    const requestedBinding = { provider: body.provider ?? null, providerSubject: body.providerSubject ?? null, providerTenantId: body.provider === "microsoft-entra-id" ? body.providerTenantId?.toLowerCase() ?? null : body.providerTenantId ?? null };
    let binding = existing ? { provider: existing.provider, providerSubject: existing.providerSubject, providerTenantId: existing.providerTenantId } : { provider: null as string | null, providerSubject: null as string | null, providerTenantId: null as string | null };
    const hasBindingInput = body.provider !== undefined || body.providerSubject !== undefined || body.providerTenantId !== undefined;
    if (hasBindingInput && existing?.provider) {
      if (requestedBinding.provider !== existing.provider || requestedBinding.providerSubject !== existing.providerSubject || requestedBinding.providerTenantId !== existing.providerTenantId) throw new ServiceError("A linked identity cannot be replaced here. Revoke the account and use the approved identity-recovery process.", 409);
    } else if (hasBindingInput && requestedBinding.provider === "microsoft-entra-id") {
      if (!requestedBinding.providerSubject || !DIRECTORY_GUID.test(requestedBinding.providerSubject) || !requestedBinding.providerTenantId || !DIRECTORY_GUID.test(requestedBinding.providerTenantId)) throw new ServiceError("Microsoft access requires a confirmed directory object ID and tenant ID.", 400);
      binding = { ...requestedBinding, providerSubject: requestedBinding.providerSubject.toLowerCase() };
    } else if (hasBindingInput && (requestedBinding.providerSubject || requestedBinding.providerTenantId || requestedBinding.provider)) {
      throw new ServiceError("Google and UNC SAML identities are linked only after verified sign-in. Leave directory identity empty.", 400);
    }
    const data = { email, role: body.role, unitId: body.unitId, instructorId: body.instructorId, active: body.active, ...binding, updatedBy: actorEmail };
    const grant = existing ? await tx.emailAccessGrant.update({ where: { id: existing.id }, data, include: grantInclude }) : await tx.emailAccessGrant.create({ data: { ...data, createdBy: actorEmail }, include: grantInclude });
    await tx.accessAudit.create({ data: { actorEmail, action: existing ? "ACCESS_UPDATED" : "ACCESS_CREATED", targetEmail: email, details: { grantId: grant.id, before: existing ? { role: existing.role, unitId: existing.unitId, instructorId: existing.instructorId, active: existing.active, provider: existing.provider } : null, after: { role: body.role, unitId: body.unitId, instructorId: body.instructorId, active: body.active, provider: binding.provider } } } });
    return grant;
  }, { isolationLevel: "Serializable" });
}
