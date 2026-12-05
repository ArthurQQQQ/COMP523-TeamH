import { NextResponse } from "next/server";
import { signOut } from "@/auth";
import { uncSamlConfig, uncSamlSameOrigin } from "@/lib/unc-saml-config";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const config = uncSamlConfig();
  const headers = { "Cache-Control": "no-store" };
  if (!config) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  if (!uncSamlSameOrigin(request, config)) return NextResponse.json({ error: "Use this workspace's sign-out control." }, { status: 403, headers });
  await signOut({ redirect: false });
  return NextResponse.redirect(`${config.origin}/`, { status: 303, headers });
}
