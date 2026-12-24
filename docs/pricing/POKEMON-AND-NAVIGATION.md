# Pokémon pricing and navigation checkpoint

## Local commits

- 8c05b4bef355fbcd1ef6f195127b0b36ad1719bb Keep pending search updates from cancelling navigation and shorten input delays
- 1773324ae7391628f09d73ebad272c38f0306466 Match Pokémon finishes to fresh quotes, completed sales and graded price history

## Pricing

The local Secret Wonders Charizard lookup returned two October 15, 2026 UTC prices from the legacy feed. Both exceeded Aura's freshness window. The saved copy lacked a confirmed finish. The configured feed also lacked graded sales.

[TCGdex](https://tcgdex.dev/markets-prices) now supplies timestamped English Pokémon TCGplayer quotes. The app checks the card ID, set code, collector number, finish and currency. It keeps the expiry rules. Only a matching confirmed copy contributes to the collection. If every available finish has a fresh USD quote, an unconfirmed raw card can show a reference range outside totals.

[PokeInvest](https://www.pokeinvest.io/developers) provides sales, condition and grade medians, and history on a detail request with a supported match. The app cross-checks the product ID, name, set, number and printing label for this supplement. A shared product ID alone is insufficient. The matched printing ID must agree on sales and history. The app shows [Prices by PokeInvest](https://www.pokeinvest.io) on relevant views, following the [display guidance](https://www.pokeinvest.io/data/commercial-use). Historical observations can appear beside grades with no current estimate. They do not enter portfolio totals.

Both integrations default on. Set PRICING_TCGDEX_ENABLED or PRICING_POKEINVEST_ENABLED to 0 to disable the corresponding adapter. Supplemental data needs TCGdex product evidence. The server defaults to the no-key PokeInvest allowance of 50 calls per day, with up to 50 recent listings per response. It reserves three calls per standard lookup and four per reverse lookup. A successful result is cached for one day. Budget exhaustion or an unmatched printing can leave gaps. No account was created. For an existing plan, POKEINVEST_API_KEY and PRICING_POKEINVEST_DAILY_LIMIT are optional server settings. The latter defaults to 30 with a key. Check the plan's monthly allowance before increasing the limit.

## Verification

- The [browser suite](../../scripts/collector-browser-e2e.mjs) navigation group passed six steps each at desktop and mobile widths including navigating away while typing in both search modes. Collection input retained all typed characters. The local preview switched from Webpack to Turbopack while retaining its disposable database. Cold route compilation time varies.
- Two live finishes for dp3-3 returned distinct quotes and sales. Checked grade switches, condition changes, time windows, history, and mobile and desktop layout. A simulated conflict verified that the confirmation control submitted the selected variant and showed a reload message.
- Isolated database checks on a temporary test account covered the unconfirmed range, both confirmed finishes, lightly played, PSA 9 and a historical-only PSA 10. Test holdings were removed. The original copy remained unmodified.
- All 709 automated tests, TypeScript, ESLint, the production build and signed-out page and API checks passed. No deployment or push.

## Worktree

Only the original changes remained outside the checkpoint.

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
