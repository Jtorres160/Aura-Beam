# Aura v1.0 release report

November 19, 2026 historical run. **NO-GO for public production.** The later [December 1 local verification](./LOCAL-RC-VERIFICATION-2026-12-01.md) records the current fixture collector flow and checks. This earlier benchmark does not establish live recognition on the current candidate. Physical-device tests and an authenticated staging run against the migrated database remain open. Exact-printing accuracy is uneven and Yu-Gi-Oh! exact sets are unverified.

## Implementation

| Area | Release candidate behavior | Main files |
| --- | --- | --- |
| Recognition | A strong automatic result goes to review when the two relevant OCR reads disagree, when the recognized title does not support the candidate, or when a catalog collector number contradicts the read. Matching printed clues move candidates up the review list. A conflict preserves candidate order. An explicit game selection that contradicts a recognized game requests a new scan. | [Scan route](../../src/app/api/scanner/scan/route.ts), [verification and ranking](../../src/lib/scanner/verify-decision.ts) |
| Camera | Burst selection and guide-aware footer reads remain active. Auto and Bulk fingerprint the frame actually sent, retain duplicate memory across preview interruptions, and suppress consecutive results for the same catalog card. Collectors can add an intentional copy directly from the current batch, with no extra OCR call. | [Capture](../../src/lib/scanner/capture.ts), [smart capture](../../src/lib/scanner/smart-capture.ts), [scanner screen](../../src/app/(app)/scanner/page.tsx) |
| Perspective pilot | A guide-constrained detector estimates four borders and a projective transform resamples the selected frame with padding. Low-support results fall back to the original frame. The pilot is behind the build-time NEXT_PUBLIC_SCANNER_RECTIFY flag. Its default is off after real-photo crop inspection found clipped detail. | [Card outline and warp](../../src/lib/scanner/card-outline.ts), [live metrics](../../src/lib/scanner/live-metrics.ts) |
| Collection | One transaction resolves the collector's primary collection, applies quantity changes, and stores a receipt for keyed writes. Repeat requests with the same key and payload replay the receipt. A key reused for a different payload receives 409. Account locking prevents duplicate initial collections. Bulk batches group database work by quantity. | [Collection service](../../src/lib/collections/collection-quantities.ts), [schema](../../prisma/schema.prisma), [additive migration](./collection-writes.sql) |
| Security and reliability | Admin authorization rechecks the database role. The existing account counters cap paid attempts at 100 per UTC day across server instances. An aborted request propagates its signal to OCR where the host exposes it. OCR failures return collector-facing messages without raw provider errors. Dependency updates were applied without a forced major upgrade. | [Admin authorization](../../src/lib/admin-auth.ts), [paid budget](../../src/lib/scanner/scan-budget.ts), [OCR](../../src/lib/scanner/extract.ts), [lockfile](../../package-lock.json) |

## Recognition path

The browser selects a usable camera frame from a burst using exposure, glare, motion readiness, and focus. The guide preserves the lower card region. The optional geometry pilot estimates and warps the borders. The API validates the image and reserves a paid attempt, then extracts full-card fields and, when applicable, reads a separate high-detail collector strip. Scryfall, Pokémon TCG, and YGOPRODeck provide printings and artwork. Candidate scoring uses visible print evidence and visual comparison when warranted. The decision gate and verifier return an accept, a review list, or a retake. The collector controls additions to the collection. Provider set and artwork coverage differ by game. [Previous audit](./audit-2026-11-19.md).

## Recognition benchmark

The [manifest](./release-corpus.json) covers all **82** available handheld phone photos, with **27 distinct card identities** and **20 independently supported printing labels**. It contains 31 MTG, 33 Pokémon, and 18 Yu-Gi-Oh! photos. Multiple exposures show the same physical cards. The cohort includes real glare, shadows, tilt, and observed blur. Pokémon printing labels use visible set symbols and collector numbers. Unknown printings are excluded from printing accuracy. A paired [harness](../../scripts/release-benchmark.mjs) used live vision and public catalogs with the same upstream reads and candidates for both policy arms. It bypassed app persistence, capture gating, device UI, local catalog, shadow embeddings, and memory serving.

### All 82 photos, verification policy comparison

| Game | Correct game | Card identity in top 3 | Correct automatic identity, before → after | Exact automatic printing, before → after | Exact printing in top 3 | Server-side recognition p50 / p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| MTG | 31/31 | 31/31 | 18 → 12 | 7/9 → 6/9 | 8/9 | 2.68 s / 4.61 s |
| Pokémon | 33/33 | 33/33 | 3 → 2 | 1/11 → 1/11 | 2/11 | 3.84 s / 6.05 s |
| Yu-Gi-Oh! | 18/18 | 18/18 | 18 → 18 | Unmeasured | Unmeasured | 2.43 s / 3.10 s |
| **Overall** | **82/82** | **82/82** | **39 → 32** | **8/20 → 7/20** | **10/20** | **3.05 s / 5.32 s** |

Review increased from 43 to 50. No wrong identities were automatically accepted in either arm. No wrong printing was automatically accepted on the 20 labeled images in either arm. One correct, labeled printing moved to review. None of the 82 photos returned a retake or infrastructure failure in this recognition-only run. False-positive rate requires independent negative photos and is unmeasured. Timing captures one shared upstream execution per pair. The 2-second median target was missed. Numeric confidence remains an internal heuristic and was not calibrated.

| Observed blur | n | Correct game | Card identity top 3 | Correct automatic identity, before → after |
| --- | ---: | ---: | ---: | ---: |
| Clear | 23 | 23/23 | 23/23 | 13 → 13 |
| Mild | 21 | 21/21 | 21/21 | 9 → 7 |
| Moderate | 2 | 2/2 | 2/2 | 0 → 0 |
| Ungraded | 36 | 36/36 | 36/36 | 17 → 12 |

### Printing-order follow-up

On a second live paired run of the same **11 printing-labeled Pokémon photos**, the final review ordering improved exact printing in the top three from **2/11 to 10/11**. The one automatic exact printing and ten review outcomes were unchanged. All 11 card identities remained in the top three. Median and p95 recognition measured 3.28 s and 4.51 s. This run isolates ranking on that subset and provides no latency comparison between rankings.

The outline pilot returned a quadrilateral on 10 of 12 guide-annotated photos. Visual inspection found crops that clipped title or collector text. This is detection coverage only, and the pilot remains disabled for release. Previous synthetic degradation tests remain capture regressions. Their rejection numbers should not be used as physical-device or live recognition metrics. [Capture audit](./audit-2026-11-19.md#measured-performance).

### Reproduce

Run the [benchmark](../../scripts/release-benchmark.mjs) from the Aura directory with Node 24, an approved image directory, and scoped benchmark credentials. Offline mode reads saved rows. Live mode requires a fresh output filename and sends the photos to the configured vision provider.

    node --import ./test/register.mjs scripts/release-benchmark.mjs --rows=<saved-jsonl>
    node --env-file=<benchmark-env> --import ./test/register.mjs scripts/release-benchmark.mjs --live --images=<local-jpegs> --rows=<new-jsonl>

Use the same inputs for both arms. For a larger cohort, pass a new manifest with the same range, printing, and blur fields. Supply independent negative files as entries with id, file, and optional blur under the negatives field. The harness then reports false accepts over those files. Keep each physical card's photos together when separating tuning and held-out examples.

## Test and security status

- **661 automated tests passed**. Production build, TypeScript, Prisma generation and validation, and ESLint passed. ESLint reported zero errors and zero warnings on project files. ONNX Runtime 1.24.3 loaded locally and created a CPU tensor.
- Chromium at a 390 × 844 viewport used a synthetic camera. It covered permission denial, a dark-frame retake, camera switching, rate-limit backoff, ending a scan during a request, a manual JPEG upload with guide metadata, candidate review, cleanup, deliberate bulk copies, and reuse of a bulk request key after a simulated lost response. Session and API responses in this browser run were simulated.
- A separate production-build HTTP smoke used real credential sign-in and an isolated database. It verified the anonymous page and API gates, authenticated collection isolation, same-key request replay, a demoted admin's existing session, malformed upload rejection, and the paid-attempt cap with Retry-After.
- The [database smoke](../../scripts/release-db-smoke.mjs) used isolated in-memory PostgreSQL via PGlite. It verified actual SQL migration and Prisma behavior for idempotency, per-account keys, payload conflict, quantity updates, rollback, first-collection rollback, missing accounts, and reset of the paid-attempt limit at midnight UTC. Physical concurrency requires staging with independent PostgreSQL connections.
- The dependency audit reported **0 critical, 0 high, 8 moderate**. The remaining paths are Sentry build tooling and the shadcn generator's ts-morph/glob stack. No request-time app import of the generator was found. ONNX remains on its existing model/runtime versions with a patched ZIP dependency. Native fingerprint and Vercel artifact behavior need staging validation before enabling the feature.

## Open release gates

- **P0 deployment gate:** Apply and verify the additive migration in staging. Check two-account access, role demotion, concurrent quantity writes, a response-loss retry across instances, and a failing bulk write against the actual deployment database.
- **P1 hardware gate:** Run the iPhone Safari and Android Chrome checklist with physical cameras and normal network conditions. The current device claims are limited to browser simulation and real photo inputs.
- **P1 accuracy gate:** Grade independent negatives, exact Yu-Gi-Oh! printings, rotated cards, more reprints and alternate artwork, multilingual cards, and severe blur. Collect latency on supported devices. Keep perspective correction off until validated against card text and footer retention.

The release candidate and migration files are local. Production approval, staging results, and release execution are separate gates. [Launch checklist](./RELEASE-CHECKLIST.md), [known limitations](./KNOWN-LIMITATIONS.md).
