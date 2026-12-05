import { createHash } from "node:crypto";
import type { CacheProvider } from "@node-saml/node-saml";
import { prisma } from "@/lib/prisma";
import { UNC_SAML_REQUEST_MS } from "@/lib/unc-saml-config";

export const samlDigest = (value: string) => createHash("sha256").update(value).digest("hex");
export const samlStateKey = (purpose: string, issuer: string, key: string) => `${purpose}:${samlDigest(`${issuer}\0${key}`)}`;

export async function consumeSamlState(key: string): Promise<string | null> {
  const rows = await prisma.$queryRaw<{ value: string }[]>`
    DELETE FROM "SamlTransientState" WHERE "key" = ${key} AND "expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') RETURNING "value"`;
  return rows[0]?.value ?? null;
}

export async function saveSamlState(key: string, value: string, expiresAt: Date): Promise<boolean> {
  // Atomic insert-if-absent; expired keys may be replaced without reviving an accepted request.
  const count = await prisma.$executeRaw`
    INSERT INTO "SamlTransientState" ("key", "value", "expiresAt") VALUES (${key}, ${value}, ${expiresAt}::timestamptz AT TIME ZONE 'UTC')
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "expiresAt" = EXCLUDED."expiresAt"
    WHERE "SamlTransientState"."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`;
  return count === 1;
}

/** Shared, issuer-separated cache, including atomic request consumption and assertion replay insertion. */
export function samlCache(issuer: string): CacheProvider {
  const keyFor = (key: string) => samlStateKey("cache", issuer, key);
  return {
    async saveAsync(key, value) {
      const createdAt = Date.now();
      return await saveSamlState(keyFor(key), value, new Date(createdAt + UNC_SAML_REQUEST_MS)) ? { value, createdAt } : null;
    },
    async getAsync(key) {
      const row = await prisma.samlTransientState.findUnique({ where: { key: keyFor(key) } });
      return row && row.expiresAt.getTime() > Date.now() ? row.value : null;
    },
    async removeAsync(key) { return key === null ? null : consumeSamlState(keyFor(key)); },
    async consumeAsync(key) { return consumeSamlState(keyFor(key)); },
    async saveIfAbsentAsync(key, value, expiresAtMs) { return saveSamlState(keyFor(key), value, new Date(expiresAtMs)); },
  };
}
