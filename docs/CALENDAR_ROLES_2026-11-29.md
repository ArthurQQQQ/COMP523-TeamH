# Calendar-first and front/admin account experiences

Calendar is the no-hash client and server default, the first navigation destination and the brand home. Assistant is second. Explicit deep links remain supported; a role without access to a destination returns to Calendar with a permission notice.

## Permissions

| Capability | Faculty | Scheduler | Admin | Viewer |
| --- | --- | --- | --- | --- |
| Read Calendar | Yes | Yes | Yes | Yes |
| Public query Agent | Yes | Yes | Yes | No |
| Own LOCAL booking create/edit/cancel | Yes | Yes | Yes | No |
| Other bookings/course changes/conflict resolution | No | Yes | Yes | No |
| Global planning, CSV and records | No | Yes | Yes | No |
| Own linked preferences/observations | Yes | When linked | When linked | No changes |
| Account grant management | No | No | Yes | No |

Ownership and capabilities are enforced in the API/service, not inferred from client controls. Batch cancellation rejects all changes if any requested record is outside Faculty ownership. Faculty Agent tools exclude planning and private teacher catalogs; published-history results exclude internal drafts and reviewer details. The mobile navigation distributes its actual visible role destinations across the bar.

## Local preview accounts

Enable only through the isolated mock launcher with `COMP523_DEMO_ACCOUNTS=true`. `/demo` offers fixed fictional Faculty/Admin identities. Sessions are signed, expiring, HTTP-only and SameSite; invalid cookies cannot fall back to the former development administrator. The mode requires a loopback disposable database and mock integrations and is disabled in production. Next's internal localhost normalization is handled using a separately validated loopback Host and exact Origin; forwarded headers are not trusted.

These are local demonstration identities. They do not create university accounts or prove ONYEN SSO. Production uses verified institution identity and active application grants. See [official SSO onboarding and prepared consultation](ONYEN_SSO_ONBOARDING.md).

## Executed feature acceptance

- Three-engine independent Faculty/Admin workflow acceptance: 9 passed, 0 failed, 0 flaky, no automatic retries.
- Three-engine 375px role-navigation acceptance: 3 passed, 0 failed, 0 flaky after reproducing a vacant Faculty tab column and removing the inherited fixed four-column layout.
- Ordinary unit suite: 1060 passed, 6 separately database-gated skipped. Unit/route tests include cookie expiry/tampering/guard, forbidden model tool batches, private-history redaction, ownership and prevalidated batch ownership.
- Full ordinary Chromium/Firefox/WebKit regression: 216 passed, 18 explicitly opt-in cases skipped, 0 failures, 0 flaky (72 ordinary cases per engine). The role and real-provider suites execute separately; their normal-suite skips do not count as passes.
- Production webpack build passed. Actual approved free-model acceptance passed 2 scenarios / 5 Chinese turns: four staff workflows and a separate Faculty public query with planning denial.
- A subsequent display-only fix gives the semester table header semantic foreground/background colors; isolated browser verification measured light contrast 14.79 and dark contrast 13.38. Business regression receipts precede this CSS-only adjustment. Matching-head CI records final-source types/lint/unit/build.

An earlier preference save in the reused test database returned 500 after 9.802 seconds, while its cleanup succeeded. The cause remains unknown. The final role acceptance used a newly migrated/seeded disposable database and passed without automated retries; it does not establish the cause or claim that the earlier error was fixed. Earlier test-authoring synchronization/locator failures and the origin normalization defect are also preserved separately in the private ledger.

The remaining institutional gates include genuine ONYEN registration, continuous authorized 25Live access, official calendar write/readback and department policy acceptance. Imported-archive confirm/reject UI remains open. See [technical walkthrough](TECHNICAL_WALKTHROUGH.md) for data management, the exact allocation objective and the Agent path.
