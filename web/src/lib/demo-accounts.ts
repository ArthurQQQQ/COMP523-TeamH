import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import type { WorkspaceAccess } from "@/services/workspace-access";

export const DEMO_COOKIE = "comp523-demo-account";
export const DEMO_SESSION_SECONDS = 4 * 60 * 60;
export const DEMO_FACULTY_ID = "comp523-fictional-demo-faculty";
export type DemoAccount = "faculty" | "admin";
const local = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function demoSheetModeAllowed(): boolean {
  return process.env.SHEETS_MODE === "off" || (process.env.SHEETS_MODE === "mock" &&
    process.env.COMP523_DEMO_SHEETS === "true" && process.env.GOOGLE_SHEET_PLAN_ONLY === "true" &&
    process.env.GOOGLE_SHEET_PLAN_INPUT_TAB === "Plan Input" && process.env.GOOGLE_SHEET_PLAN_TAB === "Plan");
}

/** This account chooser is fictional, opt-in and never a production identity provider. */
export function demoAccountsEnabled(): boolean {
  let disposable = false;
  try {
    const database = new URL(process.env.DATABASE_URL ?? "");
    disposable = ["postgres:", "postgresql:"].includes(database.protocol) && local.has(database.hostname) && database.pathname.endsWith("_demo");
  } catch { /* An absent or invalid database fails closed. */ }
  return process.env.NODE_ENV !== "production" && process.env.COMP523_DEMO_ACCOUNTS === "true" &&
    process.env.COMP523_DEMO_SERVER === "true" && disposable && (process.env.AUTH_SECRET?.length ?? 0) >= 32 &&
    process.env.GOOGLE_CALENDAR_MODE === "mock" && process.env.TWENTYFIVE_LIVE_MODE === "mock" &&
    demoSheetModeAllowed() && process.env.GOOGLE_CALENDAR_WRITE === "false";
}

function accessFor(account: unknown): WorkspaceAccess | null {
  if (account !== "faculty" && account !== "admin") return null;
  return { email: account === "faculty" ? "faculty@localhost.invalid" : "demo@localhost.invalid",
    role: account === "faculty" ? "FACULTY" : "ADMIN", instructorId: account === "faculty" ? DEMO_FACULTY_ID : null,
    unitId: null, unit: null, source: "development" };
}
const signature = (payload: string) => createHmac("sha256", process.env.AUTH_SECRET!).update(payload).digest();

export function createDemoToken(account: DemoAccount, now = Date.now()): string {
  if (!demoAccountsEnabled() || !accessFor(account)) throw new Error("Local demo accounts are unavailable.");
  const payload = Buffer.from(JSON.stringify({ account, exp: now + DEMO_SESSION_SECONDS * 1000 })).toString("base64url");
  return `${payload}.${signature(payload).toString("base64url")}`;
}

export function verifyDemoToken(token: string, now = Date.now()): WorkspaceAccess | null {
  if (!demoAccountsEnabled() || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts.every((part) => /^[a-zA-Z0-9_-]+$/.test(part))) return null;
  try {
    const actual = Buffer.from(parts[1], "base64url"), expected = signature(parts[0]);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const data = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (!data || Object.keys(data).length !== 2 || !Number.isSafeInteger(data.exp) || data.exp <= now) return null;
    return accessFor(data.account);
  } catch { return null; }
}

export async function readDemoAccess(): Promise<WorkspaceAccess | null> {
  if (!demoAccountsEnabled()) return null;
  const token = (await cookies()).get(DEMO_COOKIE)?.value;
  return token ? verifyDemoToken(token) : null;
}

export async function prepareDemoAccount(account: DemoAccount): Promise<void> {
  if (!demoAccountsEnabled() || !accessFor(account)) throw new Error("Local demo accounts are unavailable.");
  if (account === "faculty") await prisma.instructorProfile.upsert({
    where: { id: DEMO_FACULTY_ID }, update: {},
    create: { id: DEMO_FACULTY_ID, name: "Fictional demo faculty", email: "faculty@localhost.invalid" },
  });
}

/** Require an actual same-origin loopback request before setting or clearing a demo session. */
export function demoSessionRequestAllowed(request: Request): boolean {
  if (!demoAccountsEnabled()) return false;
  try {
    const url = new URL(request.url), origin = request.headers.get("origin");
    // Next may normalize Request.url to localhost while the browser uses 127.0.0.1.
    // Validate the actual Host itself; forwarded headers never select an origin.
    const authority = request.headers.get("host") ?? url.host;
    const external = new URL(`http://${authority}`);
    return url.protocol === "http:" && local.has(url.hostname) && local.has(external.hostname) &&
      external.host === authority && !external.username && !external.password && external.pathname === "/" &&
      !external.search && !external.hash && external.port === url.port && origin === external.origin &&
      request.headers.get("sec-fetch-site") !== "cross-site";
  } catch { return false; }
}
