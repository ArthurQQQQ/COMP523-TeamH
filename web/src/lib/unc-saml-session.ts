import { cookies } from "next/headers";
import { encode, decode } from "next-auth/jwt";
import { parseWorkspaceIdentity, type WorkspaceIdentity } from "@/lib/workspace-identity";
import { uncSamlConfig, UNC_SAML_COOKIE, UNC_SAML_NONCE_COOKIE, UNC_SAML_SESSION_SECONDS, type UncSamlConfig } from "@/lib/unc-saml-config";

export const uncSessionCookieOptions = { secure: true, httpOnly: true, sameSite: "lax" as const, path: "/" };
export const uncNonceCookieOptions = { secure: true, httpOnly: true, sameSite: "none" as const, path: "/" };

export async function createUncSamlSession(identity: WorkspaceIdentity, config: UncSamlConfig): Promise<string> {
  return encode({ secret: config.secret, salt: UNC_SAML_COOKIE, maxAge: UNC_SAML_SESSION_SECONDS,
    token: { kind: "unc-saml-session-v1", workspaceOrigin: config.origin, spEntityId: config.entityId, workspaceIdentity: identity, authenticatedAt: Math.floor(Date.now() / 1000) } });
}

export async function verifyUncSamlSession(value: string, config: UncSamlConfig): Promise<WorkspaceIdentity | null> {
  if (value.length > 8192) return null;
  try {
    const token = await decode({ token: value, secret: config.secret, salt: UNC_SAML_COOKIE });
    const now = Math.floor(Date.now() / 1000);
    const identity = parseWorkspaceIdentity(token?.workspaceIdentity);
    if (token?.kind !== "unc-saml-session-v1" || token.workspaceOrigin !== config.origin || token.spEntityId !== config.entityId || !identity || identity.provider !== "unc-saml" || identity.tenantId !== config.idpIssuer ||
        typeof token.authenticatedAt !== "number" || typeof token.exp !== "number" || token.exp <= now || token.authenticatedAt > now + 5 ||
        token.exp > token.authenticatedAt + UNC_SAML_SESSION_SECONDS + 5 || token.authenticatedAt + UNC_SAML_SESSION_SECONDS <= now) return null;
    return identity;
  } catch { return null; }
}

/** Return a marker for an invalid native session so it cannot fall through to a stale second provider. */
export async function readUncSamlSession(): Promise<{ present: boolean; identity: WorkspaceIdentity | null }> {
  const config = uncSamlConfig();
  if (!config) return { present: false, identity: null };
  const value = (await cookies()).get(UNC_SAML_COOKIE)?.value;
  return { present: Boolean(value), identity: value ? await verifyUncSamlSession(value, config) : null };
}

export async function clearUncSamlSession(): Promise<void> {
  const store = await cookies();
  store.set(UNC_SAML_COOKIE, "", { ...uncSessionCookieOptions, maxAge: 0 });
  store.set(UNC_SAML_NONCE_COOKIE, "", { ...uncNonceCookieOptions, maxAge: 0 });
}
