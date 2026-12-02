# Release gate run sheet and evidence record

Copy this file for one candidate build. Keep credentials, raw card images, personal data, and database dumps outside Git. Record links to restricted evidence instead.

| Field | Value |
| --- | --- |
| Candidate branch and commit SHA | Pending |
| Working tree clean and all release files tracked? | Pending; attach `git status --short --branch`, `git diff --stat`, `git diff --cached --stat` |
| Staging URL, deployment ID, UTC start/end | Pending |
| Database identifier and engine/version | Pending |
| Release engineer / database owner / mobile QA / scanner reviewer / security owner | Pending |
| Final P0 disposition / P1 disposition / public release decision | Blocked / blocked / NO-GO |

## P0: staging database and write behavior

**Prerequisites:** approved staging target, a staging-only direct PostgreSQL URL, a restorable snapshot, two separate authenticated test accounts, two independently routed app instances with independent database connections, and a known previous app build. The operator must confirm the target identifier before every command. Do not substitute a production URL.

1. Record `git rev-parse HEAD`, `git status --short --branch`, `git diff --stat`, `git diff --cached --stat`, and `git ls-files --others --exclude-standard`. Review the exact candidate and both additive SQL files, `collection-writes.sql` and `docs/pricing/pricing-schema.sql`, before testing it. Keep unrelated local edits out of the deployment artifact.
2. Capture a staging snapshot. Restore it to a separate isolated database with the provider's documented backup/restore procedure. Record snapshot ID, restore target, start/end time, table counts, and a sample of existing users, collections, cards, scan history, and quota fields. A snapshot that has not been restored is not sufficient evidence.
3. Compare staging schema with `prisma/schema.prisma`. Apply both additive SQL files through the reviewed staging direct connection before candidate app traffic. For a `psql` workflow, run `psql "$STAGING_DIRECT_URL" -v ON_ERROR_STOP=1 -f docs/scanner-v2/collection-writes.sql`, then `psql "$STAGING_DIRECT_URL" -v ON_ERROR_STOP=1 -f docs/pricing/pricing-schema.sql`. Record each exit status, migration time, and target ID. Inspect `pg_constraint` or `\d collection_writes` for the `(userId,key)` primary key and cascading user foreign key, and inspect pricing tables, indexes, row-level security, and retained legacy holdings. Check representative query plans with `EXPLAIN (ANALYZE, BUFFERS)` using staging fixture IDs; redact identifiers in the record.
4. Use two independent clients and instances. For each case below, record the two requests, response status/body hash, receipt rows, collection IDs, and before/after quantities. The API path is `/api/collections/add/bulk`; send `Content-Type: application/json`, `Idempotency-Key: <16–96 character test key>`, authenticated account cookies, and `{"cardIds":["<staging-card-id>"]}`. Keep a distinct key for each intentional addition.

| Case | Expected evidence | Result / evidence link / owner |
| --- | --- | --- |
| Concurrent first collection creation for one new account | One primary collection; quantities match accepted requests | Pending |
| Same key and payload raced across instances | One increment; one receipt; replayed response | Pending |
| Response lost after commit, retry on other instance | One increment; response and receipt match original | Pending |
| Same key with changed payload | HTTP 409; no second increment | Pending |
| New key for intentional copy | Exactly one additional increment | Pending |
| Two accounts reuse the same key | Independent receipts and isolated totals | Pending |
| Wrong-owner and unauthenticated reads/writes | Rejected; no data disclosure or mutation | Pending |
| Bulk batch with one nonexistent card | Transaction rollback: no partial quantity or receipt | Pending |
| Demoted admin and deleted account with old sessions | Privileged access ends; deleted account cannot scan/save; receipts cascade | Pending |
| Daily scan budget near UTC reset across instances | Shared limit and correct reset; `Retry-After` recorded | Pending |

5. Rehearse app rollback on staging: switch traffic back to the previous deployment, keep the additive receipt table, reconcile committed saves whose response was lost, and compare collection totals and health. Record deployment IDs, times, and reconciliation results. Use the isolated restore only for the restore drill; do not drop the receipt table to roll back an app build.

**P0 disposition:** Blocked until target, access, independent connections, and backup/restore evidence exist. Owner: database/release engineer and backend QA. Pass/fail: Pending. Evidence: Pending.

## P1: physical browsers

Open the candidate staging HTTPS URL on a physical iPhone in Safari and a physical Android phone in Chrome. Run all eight cases in `RELEASE-CHECKLIST.md`, with normal and constrained network conditions. Use the same independently labeled physical cards where possible. Capture first usable preview and capture-to-decision wall time; calculate p50/p95 separately by browser, network, and game with sample counts. Include at least one sustained Bulk session and record heat, battery, and camera indicator behavior. A simulator or uploaded still does not close this gate.

| Device / OS / browser | Build / network | Checklist cases 1–8 result | Identity / printing / review / retake evidence | Preview p50/p95 (n) | Decision p50/p95 (n) | Issues, screenshots/logs, owner |
| --- | --- | --- | --- | --- | --- | --- |
| iPhone / pending | Pending | Pending | Pending | Pending | Pending | Pending |
| Android / pending | Pending | Pending | Pending | Pending | Pending | Pending |

**P1 device disposition:** Blocked until physical devices and staging access exist. Owner: mobile QA. Pass/fail: Pending. Evidence: Pending.

## P1: labeled scanner benchmark

Use `scripts/real-card-benchmark.mjs review --output output/real-card-benchmark/after --port 4174` to verify card names, physical printings, and negatives; use `score --output output/real-card-benchmark/after --baseline output/real-card-benchmark/baseline` for paired results. For a new candidate build, follow `REAL-CARD-BENCHMARK.md` and use a new output directory. Keep repeat photos of one physical card in one split and exclude tuning images from held-out evaluation. Record photo hashes and reviewer initials without committing raw images or private labels.

| Cohort | Independently verified count | Automatic wrong accepts | Identity top 3 | Exact printing top 3 | Review / retake | p50/p95 (n) | Evidence link / reviewer |
| --- | ---: | ---: | ---: | ---: | --- | --- | --- |
| Non-card negatives | Pending | Pending | N/A | N/A | Pending | Pending | Pending |
| Yu-Gi-Oh! exact set/rarity/edition | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| Localized cards | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| Sideways/upside-down and severe blur | Pending | Pending | Pending | Pending | Pending | Pending | Pending |
| Same-art reprints and alternate artwork | Pending | Pending | Pending | Pending | Pending | Pending | Pending |

The saved 199-photo score currently has zero reviewed labels and zero verified negatives. Do not treat its accepted count as accuracy. Any silent wrong automatic accept needs a named disposition before release.

**P1 accuracy disposition:** Blocked until independent labels and held-out scores exist. Owner: scanner science and collector reviewer. Pass/fail: Pending. Evidence: Pending.

## P1: configuration and operations

| Check | Expected record | Owner / pass-fail / evidence |
| --- | --- | --- |
| Staging HTTPS host, OAuth callback, secure cookies, login/logout, pre-existing account-linking review | Host and callback match; sessions behave as designed | Release/security / Pending |
| Staging `DATABASE_URL`, `DIRECT_URL`, `NEXTAUTH_SECRET`, provider/mail keys, `CRON_SECRET`, Sentry DSNs; experimental flags off | Names and target IDs verified without recording values | Release/security / Pending |
| Read-only config preflight against declared staging HTTPS origin | `scripts/release-config-preflight.mjs` exits 0 with staging environment loaded; owner verifies actual target separately | Release/security / Pending |
| Cron absent/wrong secret and authorized scheduled run | 401 for bad auth; successful run log and phase counts | Operations / Pending |
| Demoted/deleted user with previously issued JWT on protected routes | Expected rejection; global revocation gap disposition | Security / Pending |
| Redacted Sentry test event and alert thresholds for 5xx, 429, provider errors, scan p95, collection errors, missing cron | Event received without image/body; alert owner and threshold recorded | Operations / Pending |
| `npm audit` on lockfile, advisory reachability, native ONNX and deployment artifact | Current advisory IDs and decisions; staging native load evidence | Dependency maintainer / Pending |

**P1 operations disposition:** Blocked until staging configuration and monitoring access exist. Pass/fail: Pending. Evidence: Pending.
