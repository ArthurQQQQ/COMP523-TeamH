import { NextResponse } from "next/server";
import { uncSamlConfig, uncSamlSameOrigin, UNC_SAML_NONCE_COOKIE, UNC_SAML_REQUEST_MS } from "@/lib/unc-saml-config";
import { uncNonceCookieOptions } from "@/lib/unc-saml-session";
import { beginUncSamlLogin } from "@/services/unc-saml";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
export async function POST(request: Request) {
  const config = uncSamlConfig();
  if (!config) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  if (!uncSamlSameOrigin(request, config)) return NextResponse.json({ error: "Start sign-in from this workspace." }, { status: 403, headers });
  try {
    const login = await beginUncSamlLogin(config);
    const response = NextResponse.redirect(login.url, { status: 303, headers });
    response.cookies.set(UNC_SAML_NONCE_COOKIE, login.nonce, { ...uncNonceCookieOptions, maxAge: UNC_SAML_REQUEST_MS / 1000 });
    return response;
  } catch { return NextResponse.json({ error: "University sign-in is temporarily unavailable. Please try again." }, { status: 503, headers }); }
}
