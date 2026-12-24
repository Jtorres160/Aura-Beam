# Aura visual identity

The public site uses a full-width landscape, an original compass mark, a serif wordmark and a paper-colored tool directory. The four groups are Collect, Discover, Play and Trade. The mobile app keeps Scan and Search in the header. The menu opens the rest of the library. Collection totals use a horizontal bar by game. Decks show the mana distribution computed from saved cards.

The [Moonvale illustration](../public/moonvale.webp) was generated with the built-in imagegen tool from text, then encoded as WebP. No competitor screenshots or third-party card artwork were used as input. Actual card results continue to use provider images.

## Generation prompt

Use case: stylized-concept. Create a single original panoramic fine-art fantasy illustration for the edge-to-edge backdrop of a premium trading-card collector website. Extra wide landscape format, aspect 2.5:1, no text, no lettering, no graphic overlays, no frame. Stunning hand-painted high fantasy illustration, lush gouache and ink brush textures, high production art direction. The entire LEFT 44% is quiet extremely dark petrol-black shadow, rich dimly discernible conifer silhouettes and foliage in deep blue black, low contrast negative space intended for text to be added later. On the RIGHT half only, at x=72% a magnificent solitary mythical white stag with very large elegant sweeping branching luminous pale mint antlers like ancient trees, a shimmering ivory fur mane, an intricately detailed antique gold collar ornament with a small emerald, posed majestically in profile facing left, standing on a mossy rocky knoll over a luminous teal river in an enchanted alpine valley at blue hour. Its entire elegant figure and antlers fit INSIDE the frame with breathing room above and below. A warm ivory perfectly circular full moon rises behind its head and antlers. Subtle mint aurora, layers of hazy turquoise mountains and pines behind it to the right, fireflies and delicate tiny golden leaves catching light. Beautiful restrained palette of midnight ink, deep pine greens, soft icy jade, hints of copper-gold; a striking clear focal point with cinematic light, atmosphere, and exceptional material detail. Deep near-black foreground extends across bottom. The painting looks like a beloved vintage fantasy book jacket or a meticulously painted collectible card illustration. Original fictional creature design. No existing franchise, no silhouettes of humans, no graphic design or cards, no typography.

## Local implementation checkpoint

dd252c62e8ed903a48baf2e48a505e855c29dc13 Give Aura an original Moonvale identity and reorganize collector navigation

Edge verified the landing page and tool categories at widths of 320, 390, 768 and 1440 pixels. The mobile menu, saved decks and binders, trades, search, charts, playtesting, news, rules, virtual camera and offline reload passed on the loopback fixture server. All 702 automated tests passed. ESLint, production build, authentication gates and the deck login link passed. No production data or deployment changed. Physical device recognition still needs testing.

The aura repository retained the following pre-existing worktree changes. No task changes remain unstaged.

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
