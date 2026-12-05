# Release and handoff runbook

This runbook prepares a reviewable release of the current Agent workspace while preserving prior uncommitted work. Commands below are proposed operator steps; the November 27 closeout audit did not execute installs, tests, database changes, Git mutations, deployment or external publication. Use the authorized execution environment and resource allowance already established for the task.

## 1. Freeze and record the candidate

Wait until the implementer signals that the runtime source is frozen. Record:

- base commit and branch;
- the complete tracked-change and untracked-product-file inventory;
- a SHA256 and byte size for every archived file;
- lockfile hash, migration names, bundle hash and archive hash;
- actual test revision/file digest, environment, date and results;
- limitations and institutional approvals still outstanding.

The snapshot is a **working-tree candidate based on a commit**, not a tagged commit. Do not call it `1f663ca` alone: that would omit later uncommitted product files. Never reset, stash over, prune, clean or overwrite the original working tree to produce the package.

The candidate includes the new account/observation and historical-evidence migrations. Static inspection found nine migrations, ending with `20261126000200_historical_course_evidence`. Do not replace them with a database dump or rewrite already-applied migration history.

## 2. Package the current source

Create the reviewed archive under the workspace's sibling `releases/` directory, with a new distinct filename and companion manifest. Preserve the November 24 archive as historical evidence. A current-source archive must include untracked product code and migrations; `git archive HEAD` by itself is insufficient.

Include the reviewed application source, package files and lockfile, Next/TypeScript/lint/test configuration, CI configuration, Prisma schema and every migration, mock fixtures, the public historical bundle with provenance, fictional annual CSV example, README and current user/admin/verification/policy/handoff documentation. Keep fixture/history status distinctions intact.

Exclude:

- `.git`, `node_modules`, `.next`, build outputs, TypeScript caches and browser binary downloads;
- `.env` and all environment variants except the reviewed placeholder `.env.example`;
- credentials, private keys/certificates, `.secrets`, OAuth/token stores, browser profiles/auth state and local database configuration;
- `.mock-data`, local booking state, database dumps/backups, `.vercel`, traces, browser reports and runtime logs;
- raw institutional `Reservations` exports, private administrator/account exports, mailbox material, confidential reports and unrelated datasets;
- every symlink and file outside the repository; do not follow a dependency symlink into a cache;
- unreviewed screenshots, attachments, personal files or unfamiliar fixture additions.

The known 336-record historical bundle is sourced from public UNC CS schedules and remains outside `web/public`. Its raw source facts are intentionally part of the server-only bundle; that does not permit packaging unrelated private ITS exports.

Before writing the archive, inspect the selected file list and scan it for credential patterns without printing any matched secret values. A scan is a safety aid, not a security certification. Inspect archive members after writing: no absolute paths, `..` traversal, symlink members, excluded files or duplicate member names. Recompute file digests from the archive and compare against the manifest. Record the final archive SHA256.

## 3. Reproduce from that exact archive

A second person should unpack into a new directory. Do not copy the development `node_modules` or database. Use Node 22 for parity with CI, the checked-in lockfile, PostgreSQL 16 and a **new disposable database with a name ending in `_demo`**. Any package registry install and check should use the task's approved environment.

From the unpacked `web/` directory, with an authorized isolated connection already supplied in `DATABASE_URL`:

```sh
npm ci
npx prisma migrate deploy
npx prisma generate
npx next typegen
npx tsc --noEmit
npm run lint
npm test
npm run build -- --webpack
```

For the fresh disposable demonstration database only:

```sh
npx prisma db seed
npx tsx scripts/import-historical-evidence.ts
npx tsx scripts/import-historical-evidence.ts --apply --actor local-release-check@localhost.invalid
```

Confirm 336 pending observations and 52 reference-only drafts. Repeat the import and confirm zero new evidence rows, unchanged review decisions and unchanged current inventory. A CLI audit label is not a real university login.

Configure `COMP523_DEMO_DATABASE_URL` to the **same isolated database**, then launch:

```sh
npm run dev:demo -- --port 3016 --webpack
```

In another terminal against that server:

```sh
npx playwright install chromium firefox
COMP523_E2E_BASE_URL=http://127.0.0.1:3016 npm run test:e2e -- --project=chromium --project=firefox --workers=1 --output=/tmp/comp523-release-browser-check
```

Use a new output directory if another test run exists. These browser tests deliberately create fictional bookings, grants and observations; a repeat full run needs a newly prepared disposable database or the documented fixture cleanup. Do not point them at a department database. The current history scenarios require the historical bundle to be imported first.

The guarded transactional integration tests accept only the documented loopback `comp523_agent_demo` database and explicit flags. Follow their source guards and latest verification report; do not redirect them to the deployment database. A normal unit run skips these tests and must not be reported as their execution.

For real-model acceptance, use the final [Agent configuration guide](CONVERSATIONAL_AGENT.md) and the task's approved free-only route. Record model identity, actual tool activity, errors/limits and zero-cost evidence. Do not place a key in the archive, test fixture, command history or report; do not silently fall back to a paid model. An unavailable free endpoint is a failed call, not permission to spend money.

Run the acceptance scenarios in [the closeout register](CLOSEOUT_2026-11-27.md). Save logs and screenshots outside the public archive, then publish only reviewed result summaries. Success from the old development directory is not a successful clean-unpack check.

## 4. Integrate with the team's repository

1. Preserve the frozen candidate, tracked binary diff and untracked-file manifest. Retain the original `07 Implementation` checkout and its work.
2. Read the current team main and open PRs using authorized access. The last cached remote ref is not evidence of today's team progress.
3. Create a separate integration checkout/branch from the reviewed current main. Compare overlapping files and migrations before transferring the candidate. Apply intentional changes, not a whole-directory overwrite.
4. Review the resulting diff and migration order; keep team work, lockfile and existing behavior. Resolve any schema or identity conflicts explicitly.
5. Run CI-equivalent checks, production build, guarded database tests and full browser scenarios on the **integrated revision**. The candidate Node 22 CI workflow covers installation, type generation, TypeScript, lint, ordinary Vitest and the production webpack build. Observe its actual remote result before marking it green; database and browser suites remain separate checks.
6. Prepare a PR description with final behavior, changed policy/data boundaries, executed checks and known external dependencies. Attach the candidate manifest so reviewers can trace what was tested.
7. Obtain the team's review and merge through its normal process. Record the actual merged commit/PR and CI results. Do not imply this step happened merely because a local archive exists.

This runbook does not authorize a direct push to `main`, replacing teammates' work, public exposure of private data or creating institutional access.

## 5. Deploy to the approved client environment

The department must first name the host/database, OAuth/SSO application, backup destination/retention, maintenance contact and any cost owner. Obtain approved canonical HTTPS origin and provider redirect configuration. Use managed secret storage; `.env.example` supplies names and placeholders, never production values.

Before applying migrations to an existing environment, the operator takes a protected backup and confirms a restore target. Then install from the lockfile, generate Prisma, apply additive migrations with `prisma migrate deploy`, build and start the exact accepted release behind the approved HTTPS ingress.

**Never run seed, reset, prune or destructive demo setup on an existing departmental database.** The automatic loopback demo administrator is not a production sign-in configuration. Do not carry demo state, fake accounts or local model keys into the deployment.

Configure annual CSV import first if that is the accepted initial data path. Record snapshot scope and freshness. Preserve unknown coverage in the UI. Live 25Live requires its own approved service endpoint and tested scope; file access does not establish live access. Google/Sheets production writes remain disabled until exact destinations and permissions are approved and reconciliation is tested.

Use actual approved institutional test identities to verify viewer/faculty/scheduler/admin access, account revocation, tenant/subject binding and unauthorized denial. Configure a maintained model credential only if the department accepts its provider/data policy and zero-cost quota or other explicit budget. Temporary development keys are not operational ownership.

## 6. Backup, restore and rollback acceptance

Use the hosting provider's protected backup facility or an operator-managed PostgreSQL service connection. Do not put connection passwords in the runbook, CLI arguments, chat or source. When `comp523_source` and `comp523_restore` are already configured service profiles and the restore target is a separate empty database, an operator can use:

```sh
PGSERVICE=comp523_source pg_dump --format=custom --file="$BACKUP_FILE"
pg_restore --dbname="service=comp523_restore" --no-owner --no-acl "$BACKUP_FILE"
```

The operator chooses a protected `BACKUP_FILE` location outside the repository and checks permissions. These commands are examples, not evidence that any backup exists. Do not add `--clean` or restore over the production database for an acceptance drill.

Verify migration versions, current courses/meetings, source identities, imported evidence/review metadata, access grants/audit and room-observation corrections in the restored environment. Check a known historical query and draft, without external writes. Record backup time, restore duration, result and recovery limits.

Rollback uses the previous reviewed application artifact only when its schema compatibility is established. Database recovery is an operator-approved restore/recovery procedure; deleting migrations or running `migrate reset` is not a rollback plan. Preserve evidence of failed or partial external writes for reconciliation rather than retrying blindly.

## 7. Publish and transfer ownership

The final site should link the accepted release hash and unpack/setup instructions, final specifications/architecture, verification and known limits, policy register, user/admin guides, presentation slides and final presentation video, and client access/setup/usage videos. Use accurate dates and actual meeting/submission records. Keep confidential individual reports and faculty-linked administrative exports private.

Have the client independently open the application and documentation links, run agreed real scenarios, restore a backup into the separate target and confirm ownership/support contacts. Record sign-off only after the named people complete those checks. Transfer credentials through the department's approved mechanism, not a ZIP or email body.
