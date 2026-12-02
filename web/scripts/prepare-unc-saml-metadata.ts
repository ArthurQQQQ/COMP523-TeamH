import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { proposedUncSamlMetadata } from "../src/lib/unc-saml-metadata";

const values = new Map<string, string>();
const args = process.argv.slice(2);
for (let index = 0; index < args.length; index += 2) {
  const name = args[index], value = args[index + 1];
  if (!["--origin", "--entity-id", "--cert", "--output"].includes(name) || !value || values.has(name)) throw new Error("Use --origin HTTPS_ORIGIN --entity-id ENTITY_ID --cert PUBLIC_CERT_PATH --output NEW_XML_PATH.");
  values.set(name, value);
}
if (values.size !== 4) throw new Error("Use --origin HTTPS_ORIGIN --entity-id ENTITY_ID --cert PUBLIC_CERT_PATH --output NEW_XML_PATH.");
const xml = proposedUncSamlMetadata({ origin: values.get("--origin")!, entityId: values.get("--entity-id")!, publicCert: readFileSync(resolve(values.get("--cert")!), "utf8") });
const output = resolve(values.get("--output")!);
writeFileSync(output, xml, { flag: "wx", mode: 0o600 });
console.log(`Prepared proposed public SP metadata at ${output}. Runtime sign-in remains disabled until separately approved and configured.`);
