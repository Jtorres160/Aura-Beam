# AURA pricing architecture

## Existing systems

The scanner obtains exact or candidate printing identities from the local Pokémon catalog, the Pokémon TCG API, Scryfall and YGOPRODeck. It uses OpenAI Vision and matches independently of pricing. Its saved `Card.externalId` is the Scryfall printing UUID, Pokémon set-number ID, or Yu-Gi-Oh! passcode scoped to artwork when available. A Yu-Gi-Oh! artwork match can still represent multiple sets, languages, rarities and editions. `CollectionCard` already stored quantity, an optional raw condition and notes. It had one row per collection and catalog card, with no grade, certification or physical variant fields.

The original `CardPrice` and `PriceHistory` cannot reliably reconstruct variant, condition or currency lineage. The new panel and valuations read the scoped records. Search and watchlist retain their existing catalog and alert behavior. Their historical generic quotes do not feed the new totals or charts.

## Request flow

- The scanner renders the existing result and collection controls, then mounts the pricing panel. Recognition, scan selection and intake writes do not await pricing. Ambiguous scan candidates can be reviewed and priced individually.
- Signed-in pricing reads resolve a local card ID or a strict catalog identity, select eligible provider adapters, and use a shared PostgreSQL cache. A failed source can leave other quotes visible. Escalating transport failures do not become empty market assertions.
- Each price carries the provider, currency, exact variant, grading company and grade or raw condition, and the published or observed date. A raw condition can be unspecified. Sale averages and medians use only completed transactions with amount, date and an exact grade or reported condition. Signed/error/perfect labels and mixed graders do not enter ordinary grade buckets.
- Raw, graded, listing, sale and chart values have separate semantics. The chart explicitly labels the TCG API trailing 30-day sold median. Quote trends use provider percentages or real scoped observations near the target date. A missing chart interval stays empty. Weekly and monthly views use the last available observation per bucket.

## Matching and review

Scryfall matches the card UUID and its returned set, card number, language and verified finish. The Pokémon adapter checks its native ID against expansion and collector number and enumerates distinct provider printing variants. It keeps holofoil, reverse, first edition, shadowless and unlimited variants separate. Scrydex pricing joins its English expansion and card-number combination, variant and exact company/grade.

TCG API and PriceCharting require server-managed `pricing_products` crosswalks. Keep a review record for every association. Confirm game, artwork, set, collector number, rarity, language, edition and finish across the source record and physical printing. Record the provider's exact product ID and, for TCG API, its exact `printing` string. Review duplicated names and alternate-art/set combinations against the provider catalog. An artwork-only identifier never chooses a Yu-Gi-Oh! quote automatically, even when there is one mapped option.

TCG API checks the returned card ID and printing field before reading price or sold rows. PriceCharting checks the product ID, full product title and provider set. Mapping revisions change cache keys, so old observations cannot silently follow an edited crosswalk. The raw market view shows scoped alternatives and does not import fuzzy name-search results. Sale URLs are reduced to a validated eBay item identifier, with inconsistent copies of a single sale excluded.

## Collection valuation

`CollectionCard.quantity` remains the count used by normal and bulk intake. `CollectionPricingLot` describes part of that quantity, so raw, mixed-condition and graded copies can coexist. Editing groups checks ownership, expected quantity and a revision in one transaction. Legacy raw condition is preserved. Unrecorded copies can only get a raw estimate automatically where exactly one verified-catalog Magic finish is available. Yu-Gi-Oh! and Pokémon physical variants require a collector selection. Entering a condition suppresses mismatched generic quotes.

The valuation uses one fresh, exact market quote per copy. The order is Scrydex, TCG API, legacy Pokémon TCG API, Scryfall and PriceCharting where applicable, preferring a USD quote or the sole available other currency. Quantities multiply the selected estimate. The ledger reports unpriced copies, separate native totals, raw and graded subtotal, ranking by currency, and the newest contributing quote. The optional USD total for multiple currencies uses the dated ECB reference rate. It appears only if all needed rates are available and recent. No FX conversion is applied to charts or sold listings. [ECB reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)

Certification entered by a collector is private metadata. Independent verification requires a trusted record tying the physical holding, exact printing, grade and cert to evidence reviewed outside the client. The browser cannot mark a lot as independently verified. Trusted operators can record the time and reference on the matching lot in PostgreSQL once that workflow has occurred. Record it under a lock on the parent holding, and condition the update on the exact lot ID, cert, variant, company and grade. The schema prevents two verified holdings of the same grader/cert pair. The verified subtotal is a subset of graded value. The portfolio history admits complete USD estimates on independent days and keeps the earlier basis outside the new series.

## Refresh, quotas and retention

PostgreSQL provides a timed per-key lease, shared cooldown and provider request/credit reservation. Warm workers also share identical in-flight requests. Interactive requests use bounded upstream timeouts and a retry with backoff for transient errors. Rate limits and invalid credentials open a shared cooldown. Successful reads refresh the cache after 12 hours. Quotes past their freshness window are labeled, and collection totals omit stale prices. Native snapshots and authorized provider history contain actual dated observations.

The collection endpoint reads cached quotes in batches. The collector-triggered refresh and the existing nightly job examine bounded sets of owned identities. Nightly exact pricing uses spare time after scanner catalog maintenance. Application limits apply to this pricing subsystem. Provider allocations must leave room for existing recognition and catalog calls that share upstream access. Inspect `pricing_provider_budgets.attempts` and `usedUnits` for UTC daily usage. Use each paid provider's dashboard for billing-period consumption and alarms.

Paid sources are opt-in and use server-only variables. Their normalized values are exposed only in the signed-in application, with no bulk export or general-purpose third-party pricing API. Remove a disabled provider's cache and snapshots as required by its contract. The manual migration is additive. The project uses the direct database connection for reviewed SQL, and the new tables enable row-level security for direct REST roles.

## Operator imports

Use `node --import ./test/register.mjs scripts/pricing-import.ts products <reviewed.json>` from the repository with a JSON array of crosswalks. Add `--apply` only with the intended staging or production database configured. Each row needs `provider` (`pricecharting` or `tcg-api`), canonical `identity` (for example `MTG:<Scryfall UUID>`), `productId`, `productName`, `productSet`, `variant`, `language`, and `evidence`. TCG API additionally requires the provider's exact `providerPrinting`. Use `nonfoil`, `foil`, or `etched` for Magic finishes and the preserved provider key for Pokémon. For Yu-Gi-Oh!, use an explicit set-code/rarity/edition variant key and put the entire printing audit in the review evidence. Check the exact variant on a physical comparison sample before applying a batch.

For an independently licensed sale export, use the same command with `sales`. Each reviewed row needs `identity`, `variant`, `language`, `source`, `saleId`, `status` set to `completed`, decimal-string `amount`, `currency`, `soldAt`, `evidence`, and an optional exact raw `condition` or `grader` plus `grade`. Add the authorized source name to `PRICING_SALES_SOURCES`. Import completed single-card sales with authoritative amount and exact printing evidence. Refunds, lots, relists, asking prices and ambiguous records do not qualify. Keep provider and marketplace rights and sale provenance with the import manifest.
