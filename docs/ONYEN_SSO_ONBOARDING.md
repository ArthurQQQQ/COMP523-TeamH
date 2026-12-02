# UNC ONYEN SSO integration

Checked December 2, 2026, including the authenticated application form after the account owner's Duo approval. No institutional request was submitted. Application-side code and synthetic SAML tests do not constitute UNC approval or a successful university login.

## Confirmed application process

UNC's [Service Provider Integration](https://tdx.unc.edu/TDClient/33/Portal/Requests/Service/275/Service-Provider-Integration) service supports SAML, ONYEN and MFA. Its public audience is UNC Employees. The [SSO request form](https://tdx.unc.edu/TDClient/33/Portal/Requests/ServiceOffering/300/Service-Integration-SSO/Request) was inspected while signed in; [technical consultation](https://tdx.unc.edu/TDClient/33/Portal/Requests/ServiceOffering/303/Service-Provider-Integration-Consultation) is also available.

| Required field | Preparation |
| --- | --- |
| Title | ScheduleSync classroom scheduling SAML integration |
| Requested on behalf of / requested for | Responsible applicant and confirmed faculty/unit-IT sponsor |
| Acct/Dept | Responsible department; the inspected account resolved to Computer Science |
| Preferred contact method / details | Confirm the ongoing university contact |
| SAML compatibility | Application implements a configurable SP; IAM interoperability QA remains necessary |
| Entity ID | Exact identifier agreed with IAM for the approved host |
| ACS URL | `https://<approved-host>/api/auth/unc-saml/acs` |
| Need a certificate | Coordinate X.509 signing certificate and private-key custody |
| NameID format | Persistent NameID or a released stable, non-reassigned subject; confirm semantics with IAM |
| Attributes | Minimum stable subject and institutional email; no PID, mailbox or Graph access |

The form also offers a certificate/metadata attachment and additional information. The public service lists initial integration at 7 business days, consultation at 10 and QA at 10; these are estimates, not promised approval dates. Requests can be emailed to `support@help.unc.edu` from a UNC email account. An unsent SAML registration/consultation draft was saved in the user's UNC Outlook mailbox.

## Implemented application path

Routes under `/api/auth/unc-saml` provide same-origin POST `login`, SAML POST `acs`, public `metadata`, and same-origin POST `logout`. Runtime login remains disabled until complete valid settings and both `UNC_SAML_ENABLED=true` and `UNC_SAML_APPROVED=true` exist. Do not set approval merely to make the button appear.

Required configuration: explicit HTTPS origin, SP entity ID, IdP issuer/SSO URL/signing certificate, SP private key and matching public certificate, released subject/email attribute names, and an application authentication secret. See `web/.env.example` for exact variables. No endpoint defaults to a guessed UNC address. Production keys stay in an OS credential store or deployment secret manager.

Node-SAML validates both signatures, issuer, audience, bounded timestamps, correlated requests and replay protection. Additional signed-XML checks enforce the exact ACS destination and bearer recipient. PostgreSQL transient records consume request/replay IDs atomically across processes. A browser-bound short-lived RelayState uses a Secure HttpOnly cross-site callback cookie. The normal encrypted app session uses a separate Secure HttpOnly cookie and lasts 45 minutes.

After verified identity, the app resolves an active department-managed grant and binds the stable subject/IdP issuer. Every protected request checks the current grant again. A school email domain alone creates neither a grant nor a role. Revocation and inactive departments deny access. Application logout and provider switches clear the relevant sessions; this does not claim to log the person out of every UNC service. Passwords, assertions and session cookies never go to the model.

Google and tenant-specific Entra registrations remain separate providers. Their presence does not establish approved ONYEN integration. Offline SP metadata preparation uses explicit proposed host/entity/public-certificate values without enabling login; synthetic values must not be submitted as institutional production facts.

From `web`, after the owner confirms the proposed values and public certificate:

```sh
npx tsx scripts/prepare-unc-saml-metadata.ts \
  --origin https://APPROVED_HOST \
  --entity-id https://APPROVED_HOST/api/auth/unc-saml/metadata \
  --cert /absolute/private/path/sp-public-certificate.pem \
  --output /absolute/private/path/proposed-sp-metadata.xml
```

These are placeholders, not assigned university endpoints. The preparation command needs no IdP certificate, private key, authentication secret or approval flag; it does not register the application.

### First administrator

The operator can provision the first administrator without configuring Google or Entra. Set the approved `DATABASE_URL`, email-domain allowlist and exact `UNC_SAML_IDP_ISSUER` in the operator environment, then review:

```sh
npx tsx scripts/provision-workspace-admin.ts \
  --provider unc-saml \
  --email APPROVED_UNC_EMAIL \
  --subject IAM_CONFIRMED_STABLE_SUBJECT
```

No subject is inferred from the email or ONYEN. Review mode performs no database access and redacts the stable subject in console output. An explicit `--apply` uses the existing serializable first-admin/audit transaction, refuses any existing active administrator and never overwrites an email binding. Subsequent grants are managed by the authenticated administrator. This work did not provision a real university account.

## Still required from the institution

1. Faculty/unit-IT sponsorship, departmental ownership, ongoing support and retention responsibilities.
2. Approved test/production HTTPS hosts and exact entity IDs/ACS URLs.
3. IAM metadata, trusted certificate and released stable-identifier/email attribute semantics.
4. Certificate exchange/rollover, MFA, test users, interoperability QA and production approval.
5. Any separate review of the optional external-model data flow.

## CSV data and identity are separate

The delivery direction is dated approved ITS/department CSV uploads, then Calendar and Agent queries over recorded occupancy. ONYEN authenticates the application user. It does not authenticate a CSV file or grant 25Live API or school booking authority.

A future live API integration follows the separate [University Data Assistance / Platform Plug-ins](https://tdx.unc.edu/TDClient/33/Portal/Requests/Service/34/University-Data-Assistance) process. Published requirements call for platform/unit-IT involvement and applicable reviews; the listed timeframe is several weeks. That future request is not required for the CSV handoff and was not submitted here.
