# Aura v1.0 release checklist

**December 1 status: NO-GO.** The staging P0 and physical-device, labeled-accuracy, and operations P1 gates remain blocked pending access or independently verified data. Use the [release evidence run sheet](./RELEASE-EVIDENCE-TEMPLATE.md) to record the candidate SHA, owners, commands, results, and evidence links. Local checks do not close these boxes.

The [current public release gate record](./PUBLIC-RELEASE-STATUS-2026-12-01.md) contains the latest local checks and exact external handoff.

## Build and staging setup

- [ ] Record the exact pushed candidate revision and CI run for staging. Review both additive SQL migrations, `collection-writes.sql` and `docs/pricing/pricing-schema.sql`, against the target schema. Use Node 24 and install from the lockfile with npm ci. Run Prisma generate and validate, TypeScript, npm run lint, npm test, npm run build, and npm audit.
- [ ] Set staging HTTPS and OAuth callback URLs. Configure NEXTAUTH_URL or AUTH_URL, NEXTAUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, DATABASE_URL, DIRECT_URL, OPENAI_API_KEY, and CRON_SECRET with staging credentials. Enable Sentry and verify a test event without raw images or request bodies. Use POKEMON_TCG_API_KEY where configured for the live provider. Set RESEND_API_KEY and the configured sender and recipient if email and contact are in scope.
- [ ] Run the read-only staging configuration shape check with staging variables loaded: `node --import ./test/register.mjs scripts/release-config-preflight.mjs https://<staging-host>`. A passing shape check does not verify secret validity or the deployment.
- [ ] Keep DEV_AUTH_BYPASS and DEV_AUTH_BYPASS_ALLOW_REMOTE_DB off. Keep NEXT_PUBLIC_SCANNER_RECTIFY, FINGERPRINT_SHADOW_ENABLED, RECOGNITION_MEMORY_SERVE, and fresh matching rollout flags off until validated. Preserve the existing staged catalog configuration only after comparing catalog coverage and fallbacks. NEXT_PUBLIC flags are build-time values.
- [ ] Verify the production target's allow-listed host, OAuth redirect, secure cookies, model quota, and sender domain. Run the application against staging fixtures throughout pre-release verification.

## Database and API

- [ ] Take a verified backup or snapshot and check that restoration works in an isolated environment. Compare the deployed schema with Prisma. Confirm existing users, collections, cards, catalog, scan history, and quota columns.
- [ ] Apply [collection-writes.sql](./collection-writes.sql) once to staging before the candidate switches traffic. Verify the composite key, user foreign key, and cascade on account deletion. Inspect query plans for collection lookup and writes on representative staging data.
- [ ] Apply and verify [pricing-schema.sql](../pricing/pricing-schema.sql) on staging with reviewed provider permissions and representative holdings. Confirm new pricing reads fail gracefully before the migration and that historical generic prices do not become exact-printing valuations.
- [ ] With two independent clients, force concurrent first-time collection creation, same-key retries and mismatched payloads, distinct intentional copies, wrong-owner access, and atomic rollback when a card in the batch is missing. Simulate a lost response after commit and retry the same batch. The final quantity must reflect one accepted request.
- [ ] Verify unauthenticated endpoints reject scanner and collection writes. Sign in as a collector and an admin. Demote the admin and retest privileged access with the previously issued session. Delete a staged account and confirm admin and collection access ends, paid OCR rejects it, and collection receipts cascade. Check OAuth, logout, and browser back navigation.
- [ ] Exercise both cold and warm routes. Check phone camera JPEGs, unsupported types, oversize uploads, expired sessions, rate-limit retry headers, temporary provider failure, and manual retry. Verify the daily counter across instances with staging seed values. Confirm cron rejects an absent or incorrect secret.

## Physical iPhone Safari and Android Chrome

Run every step on both browsers on representative supported devices, over staging HTTPS. Record device, OS, browser, network, test cases, results, and screenshots or logs where relevant.

1. [ ] Open the scanner, deny permission, confirm the guidance, restore permission, and reopen. Open the rear camera, switch front/rear, leave, and return. Confirm the browser's camera indicator stops when the view closes or a result is shown.
2. [ ] Scan a clear card from each game in the All filter and its explicit game filter. Compare the identity and printing to the physical card. Use a wrong game filter and check the retry guidance. Try a foil or ambiguous Yu-Gi-Oh! set and confirm the result shows the uncertainty.
3. [ ] Scan clear, mild blur, moderate blur, genuinely unreadable blur, dark, shiny, tilted, partially covered, upside-down, and sideways samples. Include an empty tabletop, a card back, an unrelated object, a Japanese card, and two same-art reprints. Record game, identity, exact printing, review options, and retake for each.
4. [ ] Use Bulk with one card stationary beyond ten seconds. Switch camera, briefly background the app, and return. Confirm the same card does not add a second queued copy. Tap Add another copy and verify the requested quantity. Swap to a different printing and check that both remain selectable.
5. [ ] With a bulk queue present, interrupt the connection during scanning and during save. Retry the unchanged batch and confirm receipt and archive totals. Force a candidate review and cancel it. Confirm already queued cards survive.
6. [ ] During Auto and Single, switch apps, lock/unlock the phone, and use back/forward while a scan is processing. Check preview recovery, stream shutdown, retry, and that late responses do not reopen or overwrite the UI.
7. [ ] With VoiceOver or TalkBack, check control names, focus order, retake feedback, review selection, bulk removal, and result announcements. Check thumb reach at narrow widths and both orientations, enlarged text, and reduced motion.
8. [ ] Record elapsed wall time from capture to decision and first usable preview, including cold start and normal/slow networks. Report p50 and p95 with sample sizes. Repeat a sustained batch and observe battery, heat, and memory symptoms.

## Approval and rollback

- [ ] Expand and re-run the [benchmark](../../scripts/release-benchmark.mjs) with independently graded negatives and exact-printing rows, including Yu-Gi-Oh! and localized cases. Review false accepts, top-three exact printing, retakes, and time by game. Resolve any silent wrong accept before public release.
- [ ] Confirm all P0 and P1 findings have an owner and disposition. Record explicit approval for production deployment. Apply both reviewed additive SQL files to production before releasing code that uses receipts or the new pricing tables. Verify migrations and app health before moving traffic.
- [ ] After an approved launch, verify OAuth and one controlled scan/save per game. Watch provider errors, 429s, post-capture latency, camera/retake reports, database/collection errors, and unexpected acceptance changes by match method. Verify cron execution.
- [ ] If regressions appear, stop traffic migration and roll back to the previous app deployment. The additive receipt table can stay in place. Preserve existing collections and receipts. Reconcile interrupted saves before encouraging users to retry through older code. Restore from backup only under the approved recovery procedure if data is actually damaged.
