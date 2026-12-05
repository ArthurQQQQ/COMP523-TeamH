import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { samlCache, samlStateKey } from "../src/services/unc-saml-store";

async function main() {
  const supplied = process.env.COMP523_SAML_TEST_DATABASE_URL;
  if (process.env.RUN_UNC_SAML_DATABASE_CHECK !== "1" || !supplied) throw new Error("Explicitly opt in with RUN_UNC_SAML_DATABASE_CHECK=1 and COMP523_SAML_TEST_DATABASE_URL pointing to a disposable local database.");
  const database = new URL(supplied);
  if (!["postgres:", "postgresql:"].includes(database.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) || database.port !== "55429" || !/^\/comp523_[a-zA-Z0-9_]+_demo$/.test(database.pathname) || process.env.DATABASE_URL !== supplied) {
    throw new Error("The selected Prisma database must exactly match the explicit loopback disposable test database.");
  }
  const issuer = `https://fictional-saml-store-${randomUUID()}.invalid`, cache = samlCache(issuer), keys = ["request", "assertion", "expired"].map((name) => samlStateKey("cache", issuer, name));
  try {
    const actual = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    if (actual[0]?.name !== database.pathname.slice(1)) throw new Error("Database binding mismatch.");
    const timezone = await prisma.$queryRaw<{ TimeZone: string }[]>`SHOW TIME ZONE`;
    if (process.env.COMP523_SAML_EXPECT_TIMEZONE && timezone[0]?.TimeZone !== process.env.COMP523_SAML_EXPECT_TIMEZONE) throw new Error("Expected PostgreSQL test time zone was not applied.");
    const now = new Date().toISOString();
    await cache.saveAsync("request", now);
    const consumed = await Promise.all([cache.consumeAsync!("request"), cache.consumeAsync!("request")]);
    if (consumed.filter((value) => value === now).length !== 1 || consumed.filter((value) => value === null).length !== 1) throw new Error("Concurrent request consumption was not atomic.");
    const replay = await Promise.all([cache.saveIfAbsentAsync!("assertion", now, Date.now() + 60_000), cache.saveIfAbsentAsync!("assertion", now, Date.now() + 60_000)]);
    if (replay.filter(Boolean).length !== 1) throw new Error("Concurrent assertion replay insert was not atomic.");
    await cache.saveIfAbsentAsync!("expired", "old", Date.now() - 1000);
    if (await cache.getAsync("expired") !== null || !await cache.saveIfAbsentAsync!("expired", now, Date.now() + 60_000)) throw new Error("Expired state handling failed.");
    console.log(JSON.stringify({ concurrentRequestConsume: "passed", concurrentAssertionReplay: "passed", expiredState: "passed", timezone: timezone[0]?.TimeZone, fictionalIssuer: issuer }));
  } finally {
    await prisma.samlTransientState.deleteMany({ where: { key: { in: keys } } });
    const remaining = await prisma.samlTransientState.count({ where: { key: { in: keys } } });
    await prisma.$disconnect();
    if (remaining !== 0) throw new Error("Owned SAML test-state cleanup failed.");
  }
}
void main().catch(() => { console.error("The guarded synthetic SAML database acceptance failed. No credentials or assertion contents are printed."); process.exitCode = 1; });
