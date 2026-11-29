# UNC ONYEN SSO integration

Checked 2026-11-29. The official [Service Provider Integration](https://tdx.unc.edu/TDClient/33/Portal/Requests/Service/275/Service-Provider-Integration) service advertises SAML integration with UNC's identity provider, Onyen and MFA. Start with [Integrate with SSO](https://tdx.unc.edu/TDClient/33/Portal/Requests/ServiceOffering/300/Service-Integration-SSO/Request) or [technical consultation](https://tdx.unc.edu/TDClient/33/Portal/Requests/ServiceOffering/303/Service-Provider-Integration-Consultation).

The public service audience is UNC Employees. A departmental faculty/staff application owner is the proposed sponsor; the request form is behind university sign-in, so its exact required fields have not been inspected. No request has been submitted and no credentials have been registered.

## Authentication and authorization

UNC verifies identity on its own domain and enforces its MFA policy. ScheduleSync then looks up an active application grant, department and linked instructor. Authentication alone grants neither administrative access nor a claim about an instructor's seniority. The application never collects an ONYEN password.

The existing Auth.js Microsoft Entra OIDC provider is optional and tenant-specific. It is not a completed ONYEN integration. IAM must confirm the supported SAML service-provider path or an approved OIDC bridge before implementation; do not invent campus OIDC endpoints or reuse unrelated application credentials.

## Engineering package to prepare

This is a proposed preparation checklist, not a transcription of the hidden request form:

- Department/service owner, application purpose, intended users and data classification.
- Approved test/production HTTPS hosts and university contact for operation and support.
- SAML entityID, assertion-consumer URL, logout behavior, metadata and certificates, after IAM confirms the protocol.
- Minimum stable subject, institutional affiliation and display attributes; identify which attributes the university will actually release.
- Role matrix: Faculty owns their local reservations/preferences; Scheduler manages scheduling; Admin manages grants; Viewer reads the calendar.
- Test cases for identity binding, unapproved accounts, revoked grants, inactive departments and session logout.

The public sources do not establish approval of localhost callbacks, production deployment, a service account, or this app's attribute release. School configuration is still required. Credentials/certificates stay in the operating-system credential store or deployment secret manager.

## Prepared consultation text — not sent

Subject: COMP523 classroom scheduling application — ONYEN SSO integration consultation

Hello ITS Identity & Access Management,

We are preparing a department-owned COMP523 classroom scheduling application with separate Faculty and administrative permissions. It uses Next.js/Auth.js and currently has optional tenant-specific Microsoft Entra OIDC support, but no university-approved SSO registration.

Could you confirm the supported integration route (SAML service provider or an approved OIDC bridge), test and production requirements, callback/ACS endpoints, metadata and certificates, minimum stable identity attributes, and applicable MFA/testing process? We need verified identity and department-managed application grants; no mailbox or Microsoft Graph access is needed.

We can provide the responsible department owner, hosting endpoints, role matrix and technical metadata for review.

Thank you.
