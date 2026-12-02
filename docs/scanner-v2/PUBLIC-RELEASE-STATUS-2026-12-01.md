# Aura public release gate record — December 1, 2026

**Decision: NO-GO. No public release was published from this candidate.** This record separates current observations from the earlier [local fixture verification](./LOCAL-RC-VERIFICATION-2026-12-01.md).

## Candidate and local evidence

- Candidate branch: `design/vault-scanner-theme`. The code checks below ran after the migration, configuration, and Sentry changes. GitHub Actions runs on candidate branch pushes.
- GitHub Actions [CI run 46796745196](https://github.com/Jtorres160/Aura-Beam/actions/runs/46796745196) succeeded for code revision `8391ff3be768215dc9a110e677db9ac82245dd02` (tests, TypeScript, lint, Prisma, disposable database and migration smoke, build, and audit gate).
- GitHub Actions [CI run 46797260011](https://github.com/Jtorres160/Aura-Beam/actions/runs/46797260011) succeeded for documentation revision `2215f1ddb02e1e46ed9b8313083d9177e1f4825c`.
- The full suite passed **696 tests** with zero failures. TypeScript, ESLint, Prisma validation, the optimized production build, and `npm audit --audit-level=high` passed. The audit still reports nine moderate advisories. The isolated database smoke passed.
- `scripts/release-migration-rehearsal.mjs` created a disposable PGlite baseline, saved and restored it, applied both additive SQL files, checked retained holdings, defaults, receipt uniqueness, pricing constraints and row-level security, then saved and restored the migrated database and checked receipt cascade. This establishes a local rehearsal only; no staging migration or staging restore occurred.
- A read-only staging configuration preflight was added at `scripts/release-config-preflight.mjs`. Against the current local `.env` it correctly failed: local app origins, missing cron secret and Sentry DSN, remote database auth bypass and its override enabled, and experimental fingerprinting enabled. **Do not use this local `.env` as staging configuration.** The preflight checks shape and destination, not credential validity or the deployed environment.
- A focused Sentry test confirmed nested image data and a pricing URL token are redacted or omitted before sending. No staging Sentry event, alert, or cron execution was observed.
- A read-only Scryfall probe fetched one current `Sol Ring` printing (UUID `fc817e07-c1f3-469f-9cf7-0945dea7400f`) and ran Aura's parser. The response was HTTP 200; Aura produced two finish-scoped quotes, both labeled Scryfall and tied to that exact UUID. This checks one public provider adapter only. No staging collection valuation, paid source, quote rights, or freshness operation was verified.

## Live recognition and accuracy

- With the fixture flag off and the isolated local database selected, a previously benchmarked real photo (`IMG_1362.HEIC`, converted to JPEG) reached the live OCR path. The configured provider returned `credit_balance_exhausted`; Aura returned OCR-stage HTTP 503. There was no identity, candidate review, or completed recognition result. This is a provider failure observation, not a recognition success.
- The saved 199-photo benchmark inventory has 199 distinct photos. Its score has **0 reviewed identity labels, 0 exact-printing labels, and 0 verified negatives**. It reports latency from a historical run, but no accuracy denominator. A current-candidate accuracy rate, wrong-accept rate, and exact-printing recall are therefore **not estimable**. No recognition threshold was changed from these unlabeled outcomes.

## External gates and smallest next action

| Gate | Current result | Required next action and evidence |
| --- | --- | --- |
| Staging HTTPS and configuration | No usable staging HTTPS URL or staging-only access supplied. The Vercel branch preview redirects to Vercel login, and its database isolation and configuration are unknown. The local `.env` fails preflight. | Create a staging HTTPS deployment for this branch, provide the URL and staging-only secret/monitoring access, then run `node --import ./test/register.mjs scripts/release-config-preflight.mjs https://<staging-host>` with those environment variables loaded. Record deployment ID and redacted configuration result. |
| Database migration and recovery | Disposable PGlite rehearsal passed; staging untouched. | Provide a staging-only direct PostgreSQL target and owner. Snapshot and restore it to an isolated target, compare schema, apply both SQL files on staging, verify rows/constraints and two-instance races, then rehearse app rollback. Record snapshot, restore and deployment IDs. |
| Live recognition | Provider account has no credits; current real-photo request returned 503. | Add provider credits. Rerun real card photos through the fixture-disabled scanner against staging; record image hashes, stages, candidate or retake results, provider errors, and human labels separately from fixture output. |
| Physical devices | The user confirmed they can run iPhone and Android checks; no staging HTTPS URL exists yet. No physical device was attached to this workstation. | Once staging HTTPS is available, run all eight cases in [RELEASE-CHECKLIST.md](./RELEASE-CHECKLIST.md) on physical iPhone Safari and Android Chrome. Record OS/browser, network, screenshots/logs, camera behavior, accessibility and latency p50/p95 by game. |
| Independent accuracy | Historical 199-photo score has zero independent labels; current provider cannot complete. | Have a collector reviewer label held-out identity, exact physical printing and negatives by image hash, excluding tuning and duplicate physical cards. Run the documented score on completed current-candidate results; inspect wrong automatic accepts before any threshold or release decision. |
| Pricing and operations | Local pricing tests and Sentry redaction test passed; staging feeds, licensing, cron and alerts unverified. | On staging, verify licensed provider rights, exact-printing quote lineage, freshness, missing-price behavior, authenticated collection valuation, cron guards and authorized run, received redacted Sentry event, alert owners and rollback procedure. |
| Public publication | No release approval, tag or candidate deployment evidence. | After every gate above passes with recorded evidence and owner approval, follow the repository's reviewed merge/deployment process, verify the deployed revision and collector flow, and only then mark public release GO. |

The repository's public homepage responded over HTTPS during a read-only reachability check. That response did not identify this candidate revision and is **not** publication evidence.

The automatic Vercel branch preview at `https://aura-beam-git-design-vault-scanner-theme-jayslims-projects.vercel.app` redirected to a Vercel login page in the browser on December 1. No application page or staging collector flow was observed there. Its backing database and deployed environment were not inspected, so no writes were attempted.
