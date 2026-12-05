import type { WorkspaceIdentity } from "@/lib/workspace-identity";

declare module "next-auth" {
  interface Session { workspaceIdentity?: WorkspaceIdentity | null }
  interface User { workspaceIdentity?: WorkspaceIdentity | null }
}
declare module "next-auth/jwt" {
  interface JWT { workspaceIdentity?: WorkspaceIdentity | null }
}
