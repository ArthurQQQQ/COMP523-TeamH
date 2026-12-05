# Calendar-first workspace and two account experiences

The user explicitly selected Calendar as the first/default page and Assistant second, and asked for distinct front-use and administration accounts plus an ONYEN integration path. Existing Apple/Stitch visual language, Calendar functionality and explicit deep links remain.

## Design

Calendar becomes the no-hash server/client default and brand home. Staff retain Calendar, Assistant, Plan, More; Faculty get Calendar, Assistant and their own account/preferences. Staff administration remains separately labeled inside More and server-rendered only when permitted.

Keep the existing four-role model. ADMIN manages access and all scheduling; SCHEDULER manages scheduling without permission grants; FACULTY queries public scheduling evidence, manages their own LOCAL reservations/preferences/observations; VIEWER reads the calendar. The optional clarification about direct booking vs approval remains open; implementation follows the stated direct-own-booking default. No approval queue is implied.

Faculty reservation ownership uses the existing server-written createdBy, never body actor/email. Validate all IDs before any batch cancellation, and reject foreign/imported records. Staff course edits and resolution stay privileged. Faculty Agent can query public courses, room occupancy and published evidence; private instructor catalogs, verified teaching evidence and planning remain staff capabilities. Filter advertised tools and reject unexpected forbidden tool execution server-side.

## Accounts

Production keeps verified Auth.js identity and current database grants. Add two fictional demo accounts through a separately enabled, loopback-only, mock-integrations-only demo mode. It uses fixed server identities, signed expiring HTTP-only sessions, explicit Demo labeling and no password collection. Never enable it in production or a real database. Existing fixed-admin test launcher remains compatible when account mode is off.

## SSO

UNC's official Service Provider Integration advertises SAML/Onyen/MFA. Current Entra OIDC code is not a completed ONYEN registration. Prepare a technical application request/checklist without sending it, inventing an issuer or registering credentials. School-controlled integration remains pending IAM confirmation.

## Validation

Tests must prove default Calendar/SSR/nav/deep links, independent Faculty/Admin sessions, own/foreign/batch booking authorization, private tool rejection, role UI separation, cookie tampering/expiry, disabled production demo mode and retained staff behavior. All mutation tests use isolated mock data. Preserve the free-only model budget and raw sources privately.
