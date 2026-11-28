# UNC accounts and verified teaching history

This implementation uses one shared UNC scheduling workspace. School and department selections are affiliation labels and access-management metadata; they do not isolate separate schools' datasets. Approved readers can see the shared schedule. No production account grants have been created as part of this implementation, and real university SSO has not been tested.

## Sign-in and access

Users sign in through a configured identity provider. The application does not collect ONYEN passwords or create its own password accounts. University SSO and any MFA approval remain with the university and the user.

An administrator must approve an exact email, role, optional department, and optional instructor-profile link. `AUTH_UNC_EMAIL_DOMAINS` defaults to `unc.edu`; additional domains require an explicit institutional decision and exact configuration. There is no automatic subdomain match, public registration, or access merely because an address ends in an allowed domain.

The supported identity paths are:

- **Verified Google:** the provider must return `email_verified: true` and a matching provider subject. A preapproved email grant binds to that subject on its first successful sign-in. Do not manually supply Google subject IDs in the access form. Explicit `ADMIN_EMAILS` entries can bootstrap a Google-verified administrator; they are an operator configuration, not a general faculty allowlist.
- **University Microsoft Entra:** configure an approved application for one tenant GUID. An administrator must first bind the grant to that user's university-confirmed directory object ID (`oid`) and tenant ID (`tid`) using **Sign-in identity**. The validated issuer, tenant and object identity must match. A Microsoft email or `preferred_username` claim alone cannot grant access. The application requests only `openid profile email`, without mailbox or Microsoft Graph photo access.

Existing provider bindings cannot be replaced through ordinary account editing. Revoke a mistaken binding and have the operator review the approved identity-recovery process. A new browser session is not evidence that an instructor is new to UNC.

| Role | Implemented access |
| --- | --- |
| Viewer | Read the shared schedule; cannot change scheduling records or access grants. |
| Faculty | Read the schedule; view their linked teaching profile/history; update their own room/building/equipment preferences and preference notes; submit and export only their linked instructor's unconfirmed room observations. |
| Scheduler | Plan, sync and edit shared scheduling/instructor/history records; confirm room observations; cannot manage account permissions. A linked scheduler can also use their own faculty profile. |
| Administrator | Scheduler capabilities plus school/department labels and exact-email grants, roles, profile links and revocation. |

Permissions and unit activation are read from the database on every request. Roles are not cached in the sign-in token. Deactivating an account or its assigned unit takes effect on the next request. The account editor prevents an administrator from revoking/downgrading their own access or removing the last active administrator. Administrative changes record the server's actor and timestamp in the access audit; clients cannot choose the actor.

## Operator configuration

Use `web/.env.example` as the configuration reference. Supply actual deployment secrets through the approved secret store/environment, and keep secrets out of source, documentation and logs. Configure the public host's provider callback URL in its approved OAuth registration.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Approved PostgreSQL database containing the migrated schema. |
| `AUTH_SECRET` | Auth.js session-signing secret. |
| `AUTH_UNC_EMAIL_DOMAINS` | Comma-separated exact approved domains; default `unc.edu`. |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Approved Google OAuth application, when using verified Google sign-in. Callback: `/api/auth/callback/google`. |
| `ADMIN_EMAILS` | Explicit Google-verified administrator bootstrap addresses. Existing grants remain authoritative; changing this setting does not promote an existing grant. |
| `AUTH_MICROSOFT_ENTRA_ID_ID`, `AUTH_MICROSOFT_ENTRA_ID_SECRET` | Approved university Entra application's client ID and secret, when using Microsoft sign-in. |
| `AUTH_MICROSOFT_ENTRA_ID_ISSUER` | `https://login.microsoftonline.com/<approved-tenant-guid>/v2.0`; `common`, `organizations` and guessed tenants are unsupported. Callback: `/api/auth/callback/microsoft-entra-id`. |
| `AUTH_DEV_ADMIN` | Local demonstration bypass only, ignored in production. Leave empty when validating real sign-in. |

Apply the repository's migrations to the approved target database before enabling access management. The account/history schema is in `web/prisma/migrations/20261126000100_accounts_and_observation_history/migration.sql`. From `web/`, with the approved environment already loaded:

```sh
npx prisma migrate deploy
npx prisma generate
```

### First Microsoft administrator

If no Google bootstrap administrator is available, an authorized operator can provision the first Entra administrator with `web/scripts/provision-workspace-admin.ts`. Obtain the operator's exact university email and directory object ID from the approved directory, and confirm that the configured issuer uses the correct tenant. Neither ID is inferred from an email.

Run from `web/` with `DATABASE_URL`, `AUTH_UNC_EMAIL_DOMAINS` and `AUTH_MICROSOFT_ENTRA_ID_ISSUER` already supplied in the process environment. The script does not load an `.env` file itself. Replace the illustrative arguments with the confirmed values locally; do not commit directory identifiers.

```sh
npx tsx scripts/provision-workspace-admin.ts --email operator@unc.edu --object-id UNIVERSITY_CONFIRMED_OBJECT_ID
```

Without `--apply`, the script validates the supplied configuration and prints a review description without querying or changing database records. It still requires `DATABASE_URL` to be present. After reviewing the exact email, tenant and object ID, the operator explicitly applies that same command:

```sh
npx tsx scripts/provision-workspace-admin.ts --email operator@unc.edu --object-id UNIVERSITY_CONFIRMED_OBJECT_ID --apply
```

Apply mode writes an audited, prebound first administrator in a serializable transaction. It refuses to run if an active administrator already exists, and refuses to overwrite an existing email grant. Further users are managed by a signed-in administrator through **Courses → Email access and departments**. Client ID/secret and `AUTH_SECRET` are also required for the subsequent actual sign-in; the bootstrap script does not test OAuth or issue credentials.

### Routine account delivery

1. Create the school/department label and keep it active.
2. Add the exact approved university email with the least privileged appropriate role and its department. Link the correct instructor profile for faculty self-service; matching a profile's email text alone does not create this link.
3. For Entra, enter the confirmed object/tenant IDs before first sign-in. For Google, leave directory identity empty and let verified sign-in bind it.
4. Have the user sign in. Review the application's **First app sign-in** and **Last app sign-in** activity separately from employment or teaching evidence.
5. Revoke access by disabling the grant. Existing audit records remain available; revocation does not delete teaching or room history.

The access list shows up to 500 units, accounts and instructor choices, plus the latest 100 audit entries. A displayed truncation notice means the list is incomplete; use the approved database/operator process to review additional records rather than treating a missing row as absence.

## Confirmed affiliation and prior teaching

Account role, employment affiliation, past course experience and stated preferences are separate facts. First app sign-in does not establish UNC start date, prior service, or an entitlement to a room. No broad seniority priority has been implemented.

Schedulers and administrators use the instructor records form to record **UNC start date**, **Affiliation evidence source**, and explicit confirmation. The server saves who confirmed it and when. A start date without a source and confirmation remains unknown for evidence purposes. Editable instructor notes are preferences, not confirmed employment/policy facts; place confirmed affiliation evidence in the dedicated source/date fields.

For a prior teaching record, supply the instructor, term (`2026FA`, `2027SP` or `2027SU` format), room, course code, exact topic when applicable, evidence source, and explicit verification. The server records the verifying scheduler and time. A historical booking, an unverified row or a course label alone does not establish prior teaching experience.

Course identity follows these rules:

- A term plus **Class Number** identifies a particular section in that term. Repeated course codes, such as COMP 79 special topics, do not identify a unique section.
- Across terms, verified experience matches normalized course code and, for special-topic courses, the exact normalized topic. A Class Number is not a cross-term course identity.
- Only verified records from earlier terms, with a source and valid verification time, contribute. Future, incomplete, ambiguous or conflicting corrections are excluded. The most recent applicable correction is considered before matching a section's identity.
- No verified history means **no verified history**, not “new professor.” Ambiguous evidence is shown as unknown. Past rooms are historical evidence, not a stated preference.

Choose **Verified teaching continuity** when the intended policy is to preserve rooms supported by verified prior teaching of the same course/topic. The preview derives this evidence on the server from stored course identity and confirmed records. It does not accept a caller-supplied seniority or verified-room list. Capacity, required equipment, exact meeting dates and occupancy remain constraints; verified history does not make an unavailable or unsuitable room assignable. Other policy choices remain available for balanced preferences and ordinary room continuity.

Linked faculty use their own profile view to read recorded affiliation/history and edit only room, building and equipment preferences plus preference notes. They cannot confirm their own UNC affiliation or verify historical teaching through that endpoint.

With an approved AI provider connected, scheduling staff can ask the Agent, for example, “Who taught COMP 79 Robotics before spring 2027, and which rooms did they use?” or “查询 2027 春季 COMP 79 Robotics 以前谁教过、用过哪些教室。” The Agent has a read-only teaching-history lookup that requires a target term and an exact special topic. Visible English/Chinese explanations and the history card come from the server result, not the model's final narrative. Incomplete/unknown results stay explicit; no result does not establish a first-time teacher. This integration was tested with a mock model; no new paid model call was made.

## Room history and handoff

Room evaluations are dated, sourced observations with confirmation state and retained corrections. A prior reservation is not an automatic quality rating. See [Room evaluations and historical handoff](ROOM_EVALUATIONS.md) for faculty scoping, confirmation, current-score summaries, corrections and authenticated CSV/JSON exports. Keep faculty-linked history in approved departmental storage rather than the public progress-report site.

## Verification boundary

Local identity, authorization, account-route and access-service tests cover verified identity binding, revocation, role boundaries, reference validation and audit behavior. First-administrator review mode was exercised without applying a grant. Real UNC Google/Entra authentication, university application consent and production account provisioning remain untested and require the approved directory/application configuration. Local demonstration access is not evidence that university SSO works.

## Deliver the recorded history

In **Courses → Instructor preferences, room records and history**, use **Look up teaching history** with the target term and course code. Special-topic COMP 79 / 590 / 790 also need their exact topic. “No verified match” means the workspace has no confirmed matching evidence; it is not a new-employee label.

**Export teaching history CSV / JSON** downloads every recorded assignment with the course/topic identity, room, evidence source, verification actor/date and confirmed affiliation provenance. The page itself shows the latest 200 assignments. An export over 50,000 records fails explicitly instead of creating a partial handoff. Room observations have their own complete versioned exports as described in [Room evaluations](ROOM_EVALUATIONS.md).

Provide these exports and a database backup to the department's designated administrator through approved storage. Keep faculty-linked observations and access records out of the public course progress website. Supply the migration, configuration guide, and the department-confirmed source data together. Automated checks of fictional demo data do not establish production identity access or actual teaching history.

Set `AUTH_URL` to the approved canonical application origin on the host (for example, the department's HTTPS URL). For local production smoke tests, use the explicit loopback origin. Keep proxy/host configuration under the deployment administrator; do not enable arbitrary untrusted hosts. Without an approved host configuration Auth.js fails closed.
