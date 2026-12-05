import { uncSamlConfig } from "@/lib/unc-saml-config";
import { uncSamlMetadata } from "@/services/unc-saml";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET() {
  const config = uncSamlConfig();
  if (!config) return Response.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(uncSamlMetadata(config), { headers: { "Content-Type": "application/samlmetadata+xml; charset=utf-8", "Cache-Control": "no-store" } });
}
