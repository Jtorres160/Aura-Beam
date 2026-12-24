# Home and card search verification

Local implementation checkpoint on design/vault-scanner-theme

abbcc170fa7ac26ce18c98ca2ac6c9182f25565f Focus Home on the collection and fix search, card details and watchlist saves across games

## Product decisions

The signed-in Home view has a search form, three counts, the three latest collection additions and the three latest watchlist entries. The public landing page retains its Moonvale artwork. Magic news has a dedicated authenticated page and source selector.

The search service can send confirmed matches to the browser while other providers finish. Only the final response can report no matches. Ordinary JSON clients still receive one complete response. Search URLs preserve the active mode, query and filters on return from a card. Lookups use the selected game's provider and distinguish outages from missing cards. The watchlist and collection use the same printing persistence code.

## Local verification

The checks used Edge, a loopback development server and a disposable database. No production writes, deployment or push occurred.

- TypeScript, ESLint, all 705 automated tests and the production build passed. With the development bypass disabled, signed-out page redirects and API access checks passed for Home and news.
- Home passed at 320, 390, 768 and 1440 pixels. Checks covered artwork loading, retry, empty and populated views, account scoping, rapid search edits, clearing results and browser Back.
- [Browser tests](../scripts/collector-browser-e2e.mjs) covered Home search, list and grid views, card details, saved cards, watchlist navigation, a simulated outage and live retry. The final run passed all groups including the offline download and reload. A previous run matched an existing Home watchlist entry during navigation. The test now waits for the search URL.
- Clicks opened Pikachu, Charizard, Dark Magician, Blue-Eyes White Dragon, Sol Ring, Black Lotus, Counterspell and Lightning Bolt. Separate desktop spot checks opened the second and sixth Pikachu results and the fifth Lightning Bolt result. The selected sets and numbers matched McDonald's Collection 2019 #6, SM Black Star Promos #SM04 and Jumpstart #342. Result order depends on the live catalogs.
- English and Spanish search, filters, market quotes, JPY conversion, deck editing, charts, playtesting, binders, collection filtering, trade balance, news, rules and virtual camera controls passed. [Library checks](../scripts/collector-tools-e2e.mjs) also verified stale writes and validation.
- [Scanner fixture checks](../scripts/local-fixture-e2e.mjs) passed for all three games, including save recovery and account isolation. Cleanup needed a fresh database connection after a local prepared statement error. The three test-only holdings were removed. Physical card recognition and real device camera behavior remain unverified.

## Worktree

The same unrelated changes remained after committing the implementation. Only the watchlist navigation edits were staged from the watchlist page. Its pre-existing import edit remains unstaged.

~~~
 M docs/scanner-v2/m3-harness/run_trocr.mjs
 M scripts/telemetry-report.mjs
 M src/app/(app)/watchlist/page.tsx
 M src/app/api/cron/analyze-scans/route.ts
 M src/app/register/page.tsx
 M src/components/cookie-consent.tsx
 M src/lib/scanner/calibration-analysis.test.ts
 M src/lib/services/catalog-refresh.ts
 M src/lib/services/catalog-repoint.test.ts
?? docs/scanner-v2/audit-2026-11-19.md
?? output/
~~~
