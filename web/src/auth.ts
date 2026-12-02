import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import { bootstrapAdministrator, configuredEntraTenant, parseWorkspaceIdentity } from "@/lib/workspace-identity";
import { authorizeWorkspaceSignIn, workspaceAccessForIdentity, type WorkspaceAccess } from "@/services/workspace-access";
import { readDemoAccess } from "@/lib/demo-accounts";
import { uncSamlConfig } from "@/lib/unc-saml-config";
import { clearUncSamlSession, readUncSamlSession } from "@/lib/unc-saml-session";

/** A university-controlled Entra registration is optional, and never defaults to a common/public tenant. */
const entraConfigured = () => Boolean(configuredEntraTenant() && process.env.AUTH_MICROSOFT_ENTRA_ID_ID && process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET);
export function workspaceSignInProviders() {
  return [
    ...(uncSamlConfig() ? [{ id: "unc-saml", label: "Continue with UNC ONYEN" }] : []),
    ...(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET ? [{ id: "google", label: "Continue with Google" }] : []),
    ...(entraConfigured() ? [{ id: "microsoft-entra-id", label: "Continue with UNC Microsoft" }] : []),
  ];
}

const { handlers, auth, signIn, signOut: providerSignOut } = NextAuth({
  providers: [Google, ...(entraConfigured() ? [MicrosoftEntraID({
    clientId: process.env.AUTH_MICROSOFT_ENTRA_ID_ID,
    clientSecret: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
    issuer: process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER,
    authorization: { params: { scope: "openid profile email" } },
    // Only identity claims are needed. Do not request Microsoft Graph profile photos or mailbox access.
    profile(profile) { return { id: profile.sub, name: profile.name, email: profile.email, image: null }; },
  })] : [])],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!account || !profile) return false;
      try {
        const identity = await authorizeWorkspaceSignIn(account, profile);
        if (!identity) return false;
        await clearUncSamlSession();
        user.workspaceIdentity = identity;
        user.email = identity.email;
        return true;
      } catch { return false; }
    },
    async jwt({ token, user, account }) {
      if (account) token.workspaceIdentity = user?.workspaceIdentity ?? null;
      return token;
    },
    async session({ session, token }) {
      const identity = parseWorkspaceIdentity(token.workspaceIdentity);
      session.workspaceIdentity = identity;
      if (session.user) session.user.email = identity?.email ?? "";
      return session;
    },
  },
});
export { handlers, auth, signIn };

/** Clear both authentication mechanisms; local sign-out does not end the campus-wide SSO session. */
export async function signOut(options?: Parameters<typeof providerSignOut>[0]) {
  await clearUncSamlSession();
  return providerSignOut(options);
}

/** Legacy synchronous bootstrap check; authorization must use a fresh workspace grant below. */
export function isAdmin(email: string | null | undefined): boolean {
  return Boolean(email && bootstrapAdministrator(email));
}

/**
 * Local development only: AUTH_DEV_ADMIN="you@unc.edu" acts as that admin without signing in,
 * until Google sign-in is set up. Ignored in production builds.
 */
export function devAdmin(): string | null {
  return process.env.NODE_ENV !== "production" && process.env.COMP523_DEMO_ACCOUNTS !== "true" && process.env.AUTH_DEV_ADMIN ? process.env.AUTH_DEV_ADMIN : null;
}

export async function requireWorkspaceAccess(): Promise<WorkspaceAccess | null> {
  if (process.env.COMP523_DEMO_ACCOUNTS === "true") return readDemoAccess();
  const dev = devAdmin();
  if (dev) return { email: dev, role: "ADMIN", unitId: null, instructorId: null, unit: null, source: "development" };
  const saml = await readUncSamlSession();
  if (saml.present) return saml.identity ? workspaceAccessForIdentity(saml.identity) : null;
  const session = await auth();
  const identity = parseWorkspaceIdentity(session?.workspaceIdentity);
  return identity ? workspaceAccessForIdentity(identity) : null;
}

/** Scheduling authority. Schedulers may plan/sync/edit records; they cannot grant account access. */
export async function requireAdmin(): Promise<string | null> {
  const access = await requireWorkspaceAccess();
  return access && (access.role === "ADMIN" || access.role === "SCHEDULER") ? access.email : null;
}

/** Permission management is restricted to ADMIN, including the existing local-only demo administrator. */
export async function requireWorkspaceAdministrator(): Promise<string | null> {
  const access = await requireWorkspaceAccess();
  return access?.role === "ADMIN" ? access.email : null;
}
