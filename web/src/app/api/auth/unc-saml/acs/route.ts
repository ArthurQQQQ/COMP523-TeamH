import { NextRequest, NextResponse } from "next/server";
import { uncSamlConfig, UNC_SAML_COOKIE, UNC_SAML_NONCE_COOKIE, UNC_SAML_SESSION_SECONDS } from "@/lib/unc-saml-config";
import { createUncSamlSession, uncNonceCookieOptions, uncSessionCookieOptions } from "@/lib/unc-saml-session";
import { finishUncSamlLogin } from "@/services/unc-saml";
import { authorizeUncSamlSignIn } from "@/services/workspace-access";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

async function readBody(request: Request): Promise<URLSearchParams> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/x-www-form-urlencoded" || !request.body) throw new Error("Invalid form.");
  const reader = request.body.getReader(), parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read(); if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 512 * 1024) { await reader.cancel(); throw new Error("Form too large."); }
      parts.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  return new URLSearchParams(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts)));
}

export async function POST(request: NextRequest) {
  const config = uncSamlConfig();
  if (!config) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  try {
    if (new URL(request.url).origin !== config.origin) throw new Error("Wrong host.");
    const form = await readBody(request);
    if (form.getAll("SAMLResponse").length !== 1 || form.getAll("RelayState").length !== 1) throw new Error("Invalid form.");
    const verified = await finishUncSamlLogin(config, form.get("SAMLResponse")!, form.get("RelayState")!, request.cookies.get(UNC_SAML_NONCE_COOKIE)?.value ?? "");
    const identity = await authorizeUncSamlSignIn(verified);
    if (!identity) throw new Error("Account is not approved.");
    const token = await createUncSamlSession(identity, config);
    const response = NextResponse.redirect(`${config.origin}/`, { status: 303, headers });
    // This host uses Auth.js defaults. Remove all existing chunks, so an old provider cannot reappear on native-session expiry.
    for (const cookie of request.cookies.getAll()) {
      if (/^(?:__Secure-)?(?:authjs|next-auth)\.session-token(?:\.\d+)?$/.test(cookie.name)) {
        response.cookies.set(cookie.name, "", { ...uncSessionCookieOptions, maxAge: 0 });
      }
    }
    response.cookies.set(UNC_SAML_NONCE_COOKIE, "", { ...uncNonceCookieOptions, maxAge: 0 });
    response.cookies.set(UNC_SAML_COOKIE, token, { ...uncSessionCookieOptions, maxAge: UNC_SAML_SESSION_SECONDS });
    return response;
  } catch {
    const response = NextResponse.json({ error: "Sign-in could not be verified, or this account has no workspace access. Start sign-in again from the workspace." }, { status: 403, headers });
    response.cookies.set(UNC_SAML_NONCE_COOKIE, "", { ...uncNonceCookieOptions, maxAge: 0 });
    return response;
  }
}
