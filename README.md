# Aura

Aura is a trading card scanner and collection app for Magic: The Gathering, Pokémon, and Yu-Gi-Oh! It combines camera capture, OCR, catalog evidence, candidate review, and collection tracking. Recognition can return a match, a review list, or a retake; a collector chooses what to save.

## Local setup

Use Node.js 24 and npm. The app uses Next.js, Prisma, and PostgreSQL.

```bash
cd aura
npm ci
cp .env.example .env
npx prisma generate
npm run dev
```

Configure a local PostgreSQL `DATABASE_URL` and the credentials needed for the features you exercise. The example file contains placeholders; do not use them in a deployed environment. The scanner needs `OPENAI_API_KEY`; Google sign-in needs `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `NEXTAUTH_URL`, and `NEXTAUTH_SECRET`. See [.env.example](.env.example) for optional providers and monitoring settings. Open `http://localhost:3000` after startup.

### Disposable local fixture flow

This path works without provider credentials or a camera. It uses synthetic, visibly labeled sample images for all three games and a local PGlite database. Fixture matching accepts only the exact generated PNG bytes, always asks the collector to review a candidate, and has no live recognition, printing verification, market quote, or price history. Never use fixture results as accuracy evidence.

After `npm ci` and `npx prisma generate`, run these commands from `aura/` in separate terminals. Use Node 24 (or replace `node` with its full path if it is not on `PATH`):

```bash
node node_modules/@electric-sql/pglite-socket/dist/scripts/server.js --db=./tmp/local-fixture-db --host=127.0.0.1 --port=38424 --max-connections=10
node scripts/local-fixture-setup.mjs
node scripts/local-fixture-dev.mjs
```

Run the setup command after the database server reports that it is listening. Then open `http://localhost:3000/scanner`, choose a game under **Local samples**, review the synthetic card, and add it to the collection. The scanner also accepts uploaded JPEG, PNG, and WebP images under 3 MB. Other images take the real recognition path and will show an unavailable result because the fixture launcher clears the OpenAI credential. To repeat the HTTP save and reload test:

```bash
node --import ./test/register.mjs scripts/local-fixture-e2e.mjs
```

The fixture launcher overrides any database URL from `.env` with loopback PGlite, uses the development-only auth bypass, and clears external vision and Sentry credentials. The setup command syncs only that disposable local database; it is not a release migration. For live provider behavior, configure the credentials and a suitable local PostgreSQL database, then use `npm run dev` without the fixture flag.

The project has reviewed SQL migrations rather than a Prisma migrations directory. Review the applicable SQL in `docs/` before using a database. Do not use `prisma db push` as a substitute for the release migration procedure.

## Checks

Run these from `aura/`:

```bash
npx prisma generate
npx prisma validate
npx tsc --noEmit
npm run lint
npm test
node --import ./test/register.mjs scripts/release-db-smoke.mjs .
npm run build
npm audit --audit-level=high
```

CI runs the same checks on Node 24. The full advisory list still needs review with `npm audit`; the high/critical CI threshold does not clear moderate findings.

## Release work

The [November 19 release report](docs/scanner-v2/RELEASE-REPORT.md) and [release checklist](docs/scanner-v2/RELEASE-CHECKLIST.md) record the earlier candidate and its open gates. The [December 1 local verification](docs/scanner-v2/LOCAL-RC-VERIFICATION-2026-12-01.md) separates the exercised fixture flow from provider and external release gates. Follow the checklist for staging migration, backup and restore, authenticated database tests, physical iPhone Safari and Android Chrome validation, benchmark labeling, and rollback rehearsal. Do not infer production readiness from local tests or a successful CI build.

The [current public release gate record](docs/scanner-v2/PUBLIC-RELEASE-STATUS-2026-12-01.md) lists the verified local checks, blocked external gates, and next actions. Public release remains NO-GO.

## Architecture

Scanner capture and UI live under `src/components/scanner` and `src/app/(app)/scanner`. The scan API and recognition pipeline are in `src/app/api/scanner` and `src/lib/scanner`. Collection writes are in `src/lib/collections`; the schema is in `prisma/schema.prisma`. Product and scanner design notes are in `docs/aura-knowledge` and `docs/scanner-v2`.
