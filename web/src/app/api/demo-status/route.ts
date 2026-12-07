import { demoSheetModeAllowed } from "@/lib/demo-accounts";

export const dynamic = "force-dynamic";

/** Allows the mutating browser suite to verify a disposable demo before running. No credentials returned. */
export function GET() {
  let disposable = false;
  try { disposable = new URL(process.env.DATABASE_URL ?? "").pathname.endsWith("_demo"); } catch { /* unconfigured */ }
  const demo = process.env.NODE_ENV !== "production" && process.env.COMP523_DEMO_SERVER === "true" && disposable &&
    process.env.AUTH_DEV_ADMIN === "demo@localhost.invalid" && process.env.GOOGLE_CALENDAR_MODE === "mock" &&
    process.env.TWENTYFIVE_LIVE_MODE === "mock" && demoSheetModeAllowed() &&
    process.env.GOOGLE_CALENDAR_WRITE === "false" && process.env.OPENROUTER_ENABLED === "false";
  return Response.json({ demo }, { status: demo ? 200 : 404, headers: { "Cache-Control": "no-store" } });
}
