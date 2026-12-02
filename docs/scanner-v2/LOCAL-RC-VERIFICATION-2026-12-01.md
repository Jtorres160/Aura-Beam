# Local release candidate verification — December 1, 2026

**Public release: NO-GO.** This records a disposable local integration run. It is not a staging, physical-device, or independently labeled accuracy result.

## Collector flow

- Started Next.js 16.4.6 in development with the explicit auth bypass and local fixture flag against a loopback PGlite database. The browser session showed the Development User.
- In the browser, selected the Magic local sample, saw a review candidate and the exact-byte evidence note, selected it, and saved it. The Collection page showed the card and "No reliable data" for value. The card detail page opened and stated that the local sample has no live quote or recorded price history. Searching the collection for Pokémon returned only the Pokémon sample.
- `scripts/local-fixture-e2e.mjs` exercised Magic, Pokémon, and Yu-Gi-Oh! image submission, fixture review, candidate selection, collection save, collection read, and card detail API. It simulated a committed save whose response was lost, constructed a new pending-write store to represent reload, retried the same key, and verified quantity increased once. It also checked altered, malformed, and oversized images and user-scoped collection reads and writes. The browser exercised one representative save; the reload and retry was tested through the running server and real database by the script.
- The fixture scan route ran with `OPENAI_API_KEY` cleared. Its exact generated PNG still returned a labeled review result. The fixture image endpoint, scan, save selection, collection read, and collection add each returned 401 when the bypass was disabled and no session was present.

## Final local checks

- Focused fixture, visible evidence, and provider error tests passed. The full suite passed: 692 tests, 0 failures. TypeScript (`tsc --noEmit`), ESLint, and the optimized production build passed.
- The lockfile was reinstalled with Node 24, Prisma Client regenerated, and the critical Windows `cross-spawn` advisory cleared by pinning 7.1.2. `npm audit --audit-level=high` passed; nine moderate advisories remain for dependency-owner review. The isolated PGlite database smoke passed.
- The local fixture is server-side, available only with the explicit flag in development against loopback storage, and compares complete generated PNG bytes before returning a candidate. The fixture branch is before any paid recognition call. Its response and UI state identify it as a local sample with no OCR, verified printing, quote, or history. Altered, malformed, and oversized requests failed safely; unauthenticated fixture and collection requests returned 401. A separate user's private card was unavailable to read, and an attempted collection add carrying that user's identifiers wrote only to the authenticated user's collection.
- The browser showed the scanner, fixture review, collection, search, and detail views. The scripted running-server check covered all three games and the reload/retry case against the isolated PGlite database.

## Provider path

An existing local OpenAI credential was present, so one previously benchmarked HEIC photo (`IMG_1362.HEIC`) was converted to an orientation-corrected JPEG and submitted to the real scan route against the isolated local database. The request did not take the fixture path. The vision provider returned `429` with `credit_balance_exhausted`; after classifying this error, Aura returned an honest OCR-stage `503` without retrying as a refillable rate limit. **Live recognition did not complete and remains unverified.** This outcome supplies no card identity or accuracy label, and no threshold was changed.

## Remaining release gates

- Staging database backup, restore, reviewed migrations, independent connection races, rollback, and production-like configuration review.
- Physical iPhone Safari and Android Chrome camera behavior, interruption and retry, latency, and accessibility on staging HTTPS.
- Independent labels for card identities, exact physical printings, and negatives; measured wrong accepts and recall on a held-out corpus.
- Provider credits and a completed real recognition run; paid source rights and pricing freshness checks; monitoring and cron execution in staging.

The local fixture flow is a reproducible integration check, not evidence that Aura can identify real cards or price them. Keep public release NO-GO until the external gates have recorded evidence and approval.
