import { NextResponse } from "next/server";
import { z } from "zod";
import { createDemoToken, demoAccountsEnabled, demoSessionRequestAllowed, prepareDemoAccount, DEMO_COOKIE, DEMO_SESSION_SECONDS } from "@/lib/demo-accounts";
import { readPlanningJson } from "@/lib/planning-request";
import { ServiceError } from "@/services/errors";

const headers = { "Cache-Control": "no-store" };
const bodySchema = z.object({ account: z.enum(["faculty", "admin", "student"]) }).strict();
function denied(request: Request) {
  if (!demoAccountsEnabled()) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  if (!demoSessionRequestAllowed(request)) return NextResponse.json({ error: "Use this local preview's own account chooser." }, { status: 403, headers });
  return null;
}
const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: false, path: "/" };
export async function POST(request: Request) {
  const failure = denied(request); if (failure) return failure;
  try {
    const body = bodySchema.safeParse(await readPlanningJson(request));
    if (!body.success) return NextResponse.json({ error: "Choose a listed demo account." }, { status: 400, headers });
    await prepareDemoAccount(body.data.account);
    const response = NextResponse.json({ ok: true }, { headers });
    response.cookies.set(DEMO_COOKIE, createDemoToken(body.data.account), { ...cookieOptions, maxAge: DEMO_SESSION_SECONDS });
    return response;
  } catch (error) {
    const status = error instanceof ServiceError && error.status >= 400 && error.status < 500 ? error.status : 500;
    return NextResponse.json({ error: "The local demo account could not be opened." }, { status, headers });
  }
}
export async function DELETE(request: Request) {
  const failure = denied(request); if (failure) return failure;
  const response = NextResponse.json({ ok: true }, { headers });
  response.cookies.set(DEMO_COOKIE, "", { ...cookieOptions, maxAge: 0 });
  return response;
}
