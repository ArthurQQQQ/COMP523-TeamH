import { X509Certificate } from "node:crypto";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { generateServiceProviderMetadata } from "@node-saml/node-saml";
import { UNC_SAML_PATH } from "./unc-saml-config";

/** Proposed public SP metadata can be reviewed by IAM before enabling runtime authentication. */
export function proposedUncSamlMetadata(input: { origin: string; entityId: string; publicCert: string }): string {
  const origin = new URL(input.origin);
  const entity = new URL(input.entityId);
  if (origin.protocol !== "https:" || origin.href !== `${origin.origin}/` || origin.username || origin.password || input.entityId.length > 200 ||
      !["https:", "urn:"].includes(entity.protocol) || entity.username || entity.password || entity.hash || /\s/.test(input.entityId)) throw new Error("Provide an explicit HTTPS application origin and absolute SP entity ID.");
  const certificate = new X509Certificate(input.publicCert);
  if (certificate.publicKey.asymmetricKeyType !== "rsa" || (certificate.publicKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048 || Date.parse(certificate.validTo) <= Date.now()) {
    throw new Error("Provide the current RSA2048-or-stronger public SP certificate.");
  }
  const xml = generateServiceProviderMetadata({ issuer: input.entityId, callbackUrl: `${origin.origin}${UNC_SAML_PATH}/acs`, wantAssertionsSigned: true });
  const document = new DOMParser().parseFromString(xml, "application/xml");
  const namespace = "urn:oasis:names:tc:SAML:2.0:metadata", ds = "http://www.w3.org/2000/09/xmldsig#";
  const descriptor = document.getElementsByTagNameNS(namespace, "SPSSODescriptor")[0];
  descriptor.setAttribute("AuthnRequestsSigned", "true");
  const key = document.createElementNS(namespace, "KeyDescriptor"); key.setAttribute("use", "signing");
  const info = document.createElementNS(ds, "ds:KeyInfo"), data = document.createElementNS(ds, "ds:X509Data"), cert = document.createElementNS(ds, "ds:X509Certificate");
  cert.appendChild(document.createTextNode(certificate.raw.toString("base64"))); data.appendChild(cert); info.appendChild(data); key.appendChild(info);
  descriptor.insertBefore(key, descriptor.firstChild);
  return new XMLSerializer().serializeToString(document);
}
