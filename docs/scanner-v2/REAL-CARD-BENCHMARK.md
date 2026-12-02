# Aura real-card photo benchmark

The November 19, 2026 run used 199 collector-supplied photographs from `Cards-20261119T220209Z-1-001/Cards`. All 199 originals were HEIC, decoded successfully, and had distinct SHA-256 hashes. The drop contained no unsupported files or decode failures. A conservative perceptual hash and matching scanner identity suggested one two-photo group in the baseline for collector review.

## Production scan runs

The runner signed into a loopback production build using Aura’s normal authentication and called `POST /api/scanner/scan` once per unique photo per build. It used a disposable local database with live OCR and catalog requests. This exercises the manual recognition route from upload through its decision gate and persistence. Device camera guidance and deployments with optional recognition memory, local catalog, or fingerprinting enabled require separate validation.

The input was the whole photo, converted to an orientation-corrected JPEG up to 1600 pixels on the long edge. Sharp applies EXIF orientation for JPEG and PNG. Libheif applied the HEIC container transforms for this drop, which contained 153 portrait and 46 landscape images. The scanner used a 0.62 collector-strip setting for these still photos without a live framing guide. Original files remained untouched. [Sharp HEIF documentation](https://sharp.pixelplumbing.com/api-output/#heif).

Both builds completed all 199 scans. These are workflow outcomes grouped by the game Aura reported. Each cell shows baseline → updated.

| Detected game | Photos per build | Accepted | Review | Retake | Error |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pokémon | 75 | 20 → 17 | 54 → 57 | 1 → 1 | 0 → 0 |
| Yu-Gi-Oh! | 56 | 53 → 54 | 1 → 1 | 2 → 1 | 0 → 0 |
| Magic: The Gathering | 66 | 30 → 29 | 36 → 37 | 0 → 0 | 0 → 0 |
| Unknown | 2 | 0 → 0 | 0 → 0 | 1 → 1 | 1 → 1 |
| **All** | **199** | **103 → 100** | **91 → 95** | **4 → 3** | **1 → 1** |

Median scan latency was **3.130 → 3.147 seconds**. P95 was **7.239 → 7.614 seconds** with 199 timing samples per build. OCR p95 was 3.239 → 3.352 seconds across 199 scans. Candidate lookup p95 was 4.344 → 4.661 seconds across 197 scans that reached it in each build. The runs used separate live provider calls, so these deltas do not isolate a speed effect from the code change.

Each result JSON includes the route outcome, detected game, accepted match or leading suggestion, catalog reference and printing fields where available, up to three returned candidates, OCR and match evidence, provider timing, and the error or retake stage. An accepted route response exposes its winning match. Review responses can expose multiple candidates. A Yu-Gi-Oh! artwork ID does not establish a physical set or printing, so those predictions retain an unknown printing.

## Observed failures and the recognition change

The baseline made no prediction for the following five photos. Visual observations here are engineering diagnostics. The collector’s verification file starts empty.

| Photo | Baseline | Evidence |
| --- | --- | --- |
| `IMG_1294.HEIC` | Pokémon retake | OCR read “Miradon” on a sideways binder photo. The visible title reads “Miraidon”. The catalog answered without a usable match. |
| `IMG_1324.HEIC` | Game unknown, no card detected | The preview is nearly black and the route returned no candidates. This image still needs collector classification for negative scoring. |
| `IMG_1336.HEIC` | Yu-Gi-Oh! retake | OCR read “Zulkin of the Ice Barrier”. The sideways card reads “Zuijin of the Ice Barrier” when turned upright. The catalog answered without a match for the OCR title. |
| `IMG_1362.HEIC` | Yu-Gi-Oh! retake | OCR dropped the comma in “Parl, Hermit of Dark World”. The provider returned HTTP 400 for both of Aura’s full-title searches without the comma. |
| `IMG_1378.HEIC` | OCR error, no prediction | The visible top card reads “Swan Song”. The scanner failed in its OCR stage before catalog lookup. The response did not establish the underlying provider cause. |

The existing Yu-Gi-Oh! provider now makes one bounded lookup with the first word after both full-title lookups return empty. It keeps only full titles that match after normalizing punctuation, case, and whitespace. The live `Parl` search returned the intended title and “Parlor Dragonmaid”. The fallback retained only “Parl, Hermit of Dark World” for the same fixed OCR string. Recognition still goes through Aura’s existing evidence and decision gates. [YGOPRODeck API guide](https://ygoprodeck.com/api-guide/).

On `IMG_1362.HEIC`, both builds read the same title without the comma. The baseline requested a retake in 2.803 seconds. The changed build accepted the catalog identity in 2.688 seconds and left the physical printing unresolved. This reproduces the lookup fix on the original photo. It establishes one engineering result and contributes zero held-out samples.

The two title transcription misses, the near-black no-card outcome, and the `IMG_1378.HEIC` OCR-stage error recurred on the updated build.

## Collector review and scoring

Open the [local review page](http://127.0.0.1:4174/). It shows an orientation-corrected preview, the untouched original as a download, the candidate artwork, printing details, and scan evidence. Confirm the visible name and game or enter a correction. Check **I verified the exact printing** only when you can verify it from the card. **Mark unreadable** and **Mark no card** are separate actions. Record blur and lighting for condition breakdowns. Use the same physical card group across repeated views and keep those views in one evaluation split.

| Accuracy measure | Verified denominator available at run completion |
| --- | ---: |
| Top-one identity and top-three identity | 0 verified card photos |
| Exact catalog printing | 0 verified printing photos |
| False positive and false suggestion | 0 verified negative photos |
| Accuracy by game, blur, and lighting | 0 verified card photos |
| Paired held-out comparison | 0 reviewed pairs |

The score reports `null` for these accuracy and failure rates until labels are available. It measures top-one and top-three identity over all verified card photos and reports accepted-only accuracy separately. Exact printing uses a provider printing ID or the verified set and collector number. Finish and edition differences that share those identifiers are outside this metric. False positives count accepted results on verified non-card photos. The score shows the number of negative scans that answered and reports review suggestions separately. Latency includes the local HTTP request, server processing, and upstream calls. It excludes HEIC decoding and the time spent waiting for a worker.

82 photos exactly matched the earlier release corpus by SHA-256. Five additional photos were inspected for failure analysis and flagged as tuning material. The remaining 112 photos are eligible by file history. The scorer also excludes collector-identified cards or physical groups linked to those 87 photos and rejects overlaps between explicit tuning and held-out labels. For an accuracy comparison, set the evaluation split to **Held-out** only for independent card identities or verified negatives. Both builds must have a result for the same photo hash. Photo-based totals can contain repeated exposures of one card.

## Run locally

Run from the Aura repository root with Node 24 and the regular development dependencies. Build Aura before each run. Supply the scanner’s configured vision credential through the environment or an ignored `.env` file.

```powershell
node --env-file=.env scripts/real-card-benchmark.mjs scan --photos 'E:/Cursor/Aura Beam/Cards-20261119T220209Z-1-001' --output output/real-card-benchmark/baseline
node scripts/real-card-benchmark.mjs review --output output/real-card-benchmark/after --port 4174
node scripts/real-card-benchmark.mjs score --output output/real-card-benchmark/after --baseline output/real-card-benchmark/baseline
```

The scan command defaults to `tests/real-cards/` when no photo path is passed. It resumes completed work for the same source and build. Use a new output directory for a rebuilt version. Keep both outputs next to `output/real-card-benchmark/ground-truth.json` to reuse the same labels, or pass the same `--truth` path explicitly. Pass `--prior` for a prior photo corpus, and pass `--tuning-photo` once per photo used in engineering. Photos, previews, scan outputs, and ground truth in the default locations stay outside Git.

## Release validation and blockers

- The full suite passed 668 tests. Standalone TypeScript, ESLint, and the local production build passed. Headless Chrome verified photo display, the original download hash, candidate display, persistent confirm/correct/unreadable/negative actions, and the 390-pixel layout. The browser verification used a disposable label file.
- Public release accuracy remains unverified until collector labels cover independent identities, exact printings and verified negatives, with coverage across all three games and realistic blur, shadow and glare. Treat accepted counts as workflow outcomes.
- Rotated or softly focused titles, near-dark photos, exact Yu-Gi-Oh! printing attribution, and physical-device validation are open. The current data supports the narrow catalog lookup fix. Changes to OCR, false-positive thresholds, or latency policy need a representative labeled holdout and device measurements.
