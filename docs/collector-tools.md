# Aura collector tools

## Release

This is a Next.js web update. Before deploying it to an existing PostgreSQL database, back up the target and apply [collector-tools.sql](collector-tools.sql) in the normal deployment process. It adds decks.cards and folders.entryIds with empty defaults. Generate the Prisma client from prisma/schema.prisma and build the application. The previous application can ignore both new columns. Keep them on rollback to preserve user data.

The landing page uses [original Moonvale artwork](../public/moonvale.webp) and a four-category toolkit. The web login sends users to My desk or the requested tool. The previous global search remains under Search → All games. Magic search and the deck and trade tools use Scryfall. The scanner retains its existing verification gates.

## Feature boundaries

- Binders group whole collection entries. Membership can overlap without multiplying holdings. Editing a binder never deletes physical holdings. Decks are separate saved plans. The API checks account ownership and the last saved timestamp before changes.
- Decks support 500 unique printings, up to 250 copies of one printing, and 1,000 total cards. Format is a label. Charts count copies and exclude lands from the mana curve. Practice is manual, including effect resolution, with a shuffled opening hand of up to seven, draws, moves, tap, untap and life. There is no format legality engine, automated opponent or full rules engine.
- Online search supports seven languages and printing filters. Offline mode includes up to 1,000 recent results. The optional Scryfall Oracle download uses IndexedDB and requires browser support for gzip decompression. The service worker provides a text reader on offline navigation to /search. Re-download to update. Offline results do not cover all translated printings. Artwork, account changes, fresh prices and scans need connectivity. Public metadata persists on the device until browser site data is cleared. No account pages are cached by the worker.
- Scryfall provides TCGplayer USD, Cardmarket EUR and digital TIX references. Card Kingdom is matched by Scryfall printing and foil flag from its bulk list. Cold server instances must download the list, so first lookup may be slow. Missing quotes remain unknown. ECB rates support conversions, excluding tickets. Trade totals use one selected market or manual per-copy prices. Trades are temporary comparisons and never transfer holdings.
- The news feed links to MTGGoldfish and EDHREC. Rule book discovers the current English text file at https://magic.wizards.com/en/rules. Providers, site markup, coverage and freshness can change.

## Verification

Use a disposable local fixture database and the existing scripts/local-fixture-dev.mjs setup. Never point the fixture tests at real accounts. The API and browser tests require the loopback fixture server, and the browser suite uses Edge and live public data. The download check is opt-in. For the default app port, run the following in aura.

```powershell
npm test
npm run lint
npm run build
node --import ./test/register.mjs scripts/local-fixture-e2e.mjs http://127.0.0.1:3000
node scripts/collector-tools-e2e.mjs http://127.0.0.1:3000
npm install --prefix tmp/tools --no-audit --no-fund playwright-core@1.66.1
node scripts/collector-browser-e2e.mjs tour search decks binders trades news camera download
```

For another port, change the two URLs and set COLLECTOR_ORIGIN for the browser suite. Set AURA_FIXTURE_DB_PORT consistently across the fixture scripts. Local results are recorded in the checkpoint. Production deployment, a physical phone scan benchmark and a real Google sign-in remain outside this local verification.

## Local checkpoint · 2026-12-20

Implementation commit `01c33b76f74714b121a09996890befc66f71284e` — Redesign Aura and add Magic search, binders, decks, playtesting and market tools.

- Passed 702 tests in 164 suites, with no skips or failures. ESLint, TypeScript and Next production build passed. Verified unauthenticated redirects for six tool pages, HTTP 401 for four APIs, and the landing page link to deck sign-in against the production build.
- Local PGlite on loopback only. Repeated the additive SQL upgrade twice against existing test rows and verified preservation and empty defaults. Tested binder and deck saves, stale write conflicts, deletion, invalid data and inaccessible entries.
- Edge at 390×844 passed search, Spanish and English results, JPY conversion, collection save, offline filtering, deck and binder reload, charts, play through library exhaustion, trade balance, news and rules. Live API queries also returned German, French, Italian, Russian and Japanese printings. A 39,415-card download passed offline reload and text search. Inspected the landing page at 1440 and 390 pixels wide.
- At 375×667 the dev toolbar and metrics obscured Close. Retested with the fixture toolbar off and diagnostics moved. A virtual camera streamed frames and closed with tabs restored. Scanner fixtures passed three games, retry safety, input rejection and account isolation. Physical-camera recognition remains unverified.
- Repository boundary is aura. Final source status retained the nine pre-existing modified files and the untracked scanner audit and output directory. No other changes were staged with the implementation. No push or live database change. The next release step is staging the schema upgrade and testing with physical cards on a phone.
