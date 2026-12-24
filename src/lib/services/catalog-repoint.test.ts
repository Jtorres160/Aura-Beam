// M-CATALOG · M4 — local catalog repoint invariants.
//
// The repoint moves candidate generation + the by-id selection re-fetch off the
// live api.pokemontcg.io and onto our own catalog_cards, behind
// CATALOG_LOCAL_ENABLED, FAIL-OPEN. The two properties this file pins down:
//
//   1. PARITY — a local catalog hit returns card data byte-identical to what the
//      live API path would have produced for the same printing. The catalog
//      stores formatPokemonCard()'s own output, and formatCatalogCard() is its
//      exact inverse; this proves the round trip is lossless, INCLUDING prices,
//      the null-set edge, and the ptcgoCode-vs-id setCode fallback.
//
//      ONE DOCUMENTED EXCEPTION: `types` (the Pokémon energy type, added for the
//      reveal accent — see lib/cards/card-color.ts). catalog_cards has no column
//      for it, so a local hit CANNOT answer it. The round-trip assertion below
//      therefore covers every resolution field and asserts the divergence
//      explicitly, rather than quietly widening to accommodate it: a local hit
//      must leave `types` UNDEFINED — "this source does not carry the field" —
//      and must never emit `[]`, which would be the card claiming to have no
//      type. Consequence, measured: 57/57 of the Pokémon cards users have
//      actually scanned are present in catalog_cards, so with the flag on in
//      production every Pokémon reveal currently renders flat. Closing that needs
//      a nullable `types` column on catalog_cards plus a build-catalog backfill —
//      a schema change, deliberately not bundled into the design wiring.
//
//   2. FAIL-OPEN — a local miss or a local error never asserts "not found". It
//      returns null so the caller falls through to the live API. A miss must
//      degrade to today's behavior, not to a worse one.
//
// The flag-OFF byte-identical guarantee is enforced by the EXISTING suites
// (candidate-truth.test.ts, printing-lookup-truth.test.ts): they exercise the
// Pokémon candidate + by-id paths with CATALOG_LOCAL_ENABLED unset, so if the
// repoint changed the flag-off code path they would break. Here we assert the
// default is OFF, then drive the local path directly with an injected fake
// catalog (the real DB is production — never touched by tests).
//
// Run: node --import ./test/register.mjs --test src/lib/services/catalog-repoint.test.ts

import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { formatPokemonCard } from "@/lib/services/pokemon";
import type { CatalogCardRow, CatalogDb } from "@/lib/services/pokemon-catalog";

// This file tests local-catalog helpers directly, but its flag assertion must
// not depend on a developer's `.env`. Control the flag before pokemon-catalog.ts
// and candidates.ts snapshot CATALOG_LOCAL_ENABLED at module import time.
process.env.CATALOG_LOCAL_ENABLED = "0";

const {
  CATALOG_LOCAL_ENABLED,
  formatCatalogCard,
  catalogSearchBySetAndNumber,
  catalogFetchAllPrintings,
  catalogFetchCardById,
} = await import("@/lib/services/pokemon-catalog");
const { fetchPokemonPrintingsLocal } = await import("@/lib/scanner/candidates");
import type { CandidatePrinting } from "@/lib/scanner/evidence";

// ─── Fixtures: raw pokemontcg.io card objects across eras/edge cases ─────────

const apiCards: Record<string, any> = {
  // Holo with a full tcgplayer price block + nested set (ptcgoCode present).
  holo: {
    id: "base1-1",
    name: "Alakazam",
    number: "1",
    rarity: "Rare Holo",
    set: { id: "base1", name: "Base", ptcgoCode: "BS", printedTotal: 102 },
    images: { small: "s.png", large: "l.png" },
    tcgplayer: { prices: { holofoil: { low: 40, mid: 60, high: 120, market: 71.88 } } },
  },
  // Brand-new set: TCGplayer hasn't posted a market figure yet → price 0/null.
  unpriced: {
    id: "me5-1",
    name: "Tropius",
    number: "1",
    rarity: "Common",
    set: { id: "me5", name: "Pitch Black", ptcgoCode: "PBL", printedTotal: 100 },
    images: { small: "s.png", large: "l.png" },
    tcgplayer: { prices: {} },
  },
  // Older set with NO ptcgoCode → formatPokemonCard falls setCode back to set.id.
  noPtcgo: {
    id: "xy0-1",
    name: "Weedle",
    number: "1",
    rarity: "Common",
    set: { id: "xy0", name: "Kalos Starter Set", printedTotal: 39 },
    images: { small: "s.png", large: "l.png" },
    tcgplayer: { prices: { normal: { market: 1.26 } } },
  },
};

/** Reproduce exactly what scripts/build-catalog.mjs persists from a formatted
 *  card — the row formatCatalogCard() must invert back to the same printing. */
function rowFromPrinting(p: CandidatePrinting): CatalogCardRow {
  return {
    externalId: p.externalId,
    name: p.name,
    setName: p.setName,
    setCode: p.setCode ?? null,
    setPrintedSize: p.setPrintedSize ?? null,
    collectorNumber: p.collectorNumber ?? null,
    rarity: p.rarity,
    imageUrl: p.imageUrl ?? null,
    thumbnailUrl: p.thumbnailUrl ?? null,
    marketPrice: p.price?.marketPrice ?? null,
    lowPrice: p.price?.lowPrice ?? null,
    midPrice: p.price?.midPrice ?? null,
    highPrice: p.price?.highPrice ?? null,
  };
}

/** A fake catalog. Records the last `where` it was queried with and returns
 *  canned rows — no DB, no network. */
function fakeDb(opts: {
  findMany?: (args: any) => CatalogCardRow[];
  findUnique?: (args: any) => CatalogCardRow | null;
  throwOn?: "findMany" | "findUnique";
}): CatalogDb & { lastWhere?: any; lastArgs?: any } {
  const db: any = {
    catalogCard: {
      findMany: async (args: any) => {
        db.lastWhere = args?.where;
        db.lastArgs = args;
        if (opts.throwOn === "findMany") throw new Error("simulated catalog DB error");
        return opts.findMany ? opts.findMany(args) : [];
      },
      findUnique: async (args: any) => {
        db.lastWhere = args?.where;
        if (opts.throwOn === "findUnique") throw new Error("simulated catalog DB error");
        return opts.findUnique ? opts.findUnique(args) : null;
      },
    },
  };
  return db;
}

/**
 * Assert a local catalog hit matches the live-API answer across every resolution
 * field, and that it reports `types` as UNKNOWN rather than fabricating one.
 *
 * The held-out field is stated in exactly one place — here — so widening the
 * exception later takes a deliberate edit to a named helper instead of quietly
 * loosening four separate deepEqual calls. See the PARITY note at the top.
 */
function assertCatalogParity(local: CandidatePrinting, live: CandidatePrinting) {
  const liveResolution = { ...live };
  delete liveResolution.types;
  const { types: localTypes, ...localResolution } = local;
  assert.deepEqual(localResolution, liveResolution);
  assert.equal(localTypes, undefined, "a local hit must not fabricate a type answer");
}

// ─── 1. Parity: a local hit == the live-API answer ───────────────────────────

describe("formatCatalogCard — lossless inverse of formatPokemonCard", () => {
  for (const [label, apiCard] of Object.entries(apiCards)) {
    test(`round-trips "${label}" to byte-identical card data`, () => {
      // What the live API path would have returned for this exact card:
      const live = formatPokemonCard(apiCard);
      // What a local catalog hit returns for the row build-catalog stored:
      const local = formatCatalogCard(rowFromPrinting(live));
      // The load-bearing claim of the whole task: identical across every
      // resolution field, with `types` held out — see the PARITY note above.
      assertCatalogParity(local, live);
    });
  }

  test("an unpriced card surfaces marketPrice null on BOTH paths — never 0", () => {
    // The distinction this asserts: "no source quoted a price" is null, and a
    // real valuation is a number. Coalescing to 0 (what both paths used to do)
    // makes an unpriced card indistinguishable from a worthless one, and there
    // is no way to recover the difference downstream.
    const live = formatPokemonCard(apiCards.unpriced);
    assert.equal(live.price.marketPrice, null);
    const local = formatCatalogCard(rowFromPrinting(live));
    assert.equal(local.price.marketPrice, null);
    assert.deepEqual(local.price, live.price);
  });

  test("setCode falls back to set.id when ptcgoCode is absent — preserved through the round trip", () => {
    const live = formatPokemonCard(apiCards.noPtcgo);
    assert.equal(live.setCode, "xy0"); // no ptcgoCode → set.id
    assert.equal(formatCatalogCard(rowFromPrinting(live)).setCode, "xy0");
  });
});

// ─── 2. Query semantics mirror the live provider's tolerances ────────────────

describe("catalogSearchBySetAndNumber — matches the live query's tolerances", () => {
  test("a zero-padded collector number matches both padded and bare forms", async () => {
    const db = fakeDb({ findMany: () => [] });
    await catalogSearchBySetAndNumber("BS", "021", db);
    assert.deepEqual(db.lastWhere.collectorNumber, { in: ["021", "21"] });
  });

  test("an already-bare number queries just the one form", async () => {
    const db = fakeDb({ findMany: () => [] });
    await catalogSearchBySetAndNumber("BS", "21", db);
    assert.deepEqual(db.lastWhere.collectorNumber, { in: ["21"] });
  });

  test('a "021/102" style number strips the denominator first', async () => {
    const db = fakeDb({ findMany: () => [] });
    await catalogSearchBySetAndNumber("BS", "021/102", db);
    assert.deepEqual(db.lastWhere.collectorNumber, { in: ["021", "21"] });
  });

  test("set code is matched case-insensitively (ptcgoCode OR set.id both stored as one column)", async () => {
    const db = fakeDb({ findMany: () => [] });
    await catalogSearchBySetAndNumber("bs", "1", db);
    assert.deepEqual(db.lastWhere.setCode, { equals: "bs", mode: "insensitive" });
    assert.equal(db.lastWhere.game, "POKEMON");
  });

  test("maps hits through formatCatalogCard", async () => {
    const row = rowFromPrinting(formatPokemonCard(apiCards.holo));
    const db = fakeDb({ findMany: () => [row] });
    const out = await catalogSearchBySetAndNumber("BS", "1", db);
    assert.equal(out.length, 1);
    assertCatalogParity(out[0], formatPokemonCard(apiCards.holo));
  });
});

describe("catalogFetchCardById — by-id local re-fetch", () => {
  test("a hit is formatted; queried by externalId", async () => {
    const row = rowFromPrinting(formatPokemonCard(apiCards.holo));
    const db = fakeDb({ findUnique: () => row });
    const out = await catalogFetchCardById("base1-1", db);
    assert.deepEqual(db.lastWhere, { externalId: "base1-1" });
    assert.ok(out, "expected a formatted printing");
    assertCatalogParity(out, formatPokemonCard(apiCards.holo));
  });

  test("a miss returns null (caller falls through to the live API)", async () => {
    const db = fakeDb({ findUnique: () => null });
    assert.equal(await catalogFetchCardById("nope-0", db), null);
  });
});

// ─── 3. Fail-open orchestration (candidates.fetchPokemonPrintingsLocal) ───────

describe("fetchPokemonPrintingsLocal — fail-open, never a fabricated absence", () => {
  test("a set/number hit whose name matches is a verified fallback", async () => {
    const row = rowFromPrinting(formatPokemonCard(apiCards.holo));
    const db = fakeDb({
      // Only the set/number query returns the single hit.
      findMany: (args) => (args.where.collectorNumber ? [row] : []),
    });
    const outcome = await fetchPokemonPrintingsLocal("Alakazam", "BS", "1", db);
    assert.ok(outcome);
    assert.equal(outcome!.status, "found");
    assert.equal(
      outcome!.status === "found" ? outcome!.fallbackMethod : null,
      "set-cn-verified",
    );
    // Card data is exactly the live-path answer.
    const fallbackCard = outcome!.status === "found" ? outcome!.fallbackCard : null;
    assert.ok(fallbackCard, "expected a fallback card");
    assertCatalogParity(fallbackCard, formatPokemonCard(apiCards.holo));
  });

  test("all printings of a name come back as candidates", async () => {
    const row = rowFromPrinting(formatPokemonCard(apiCards.holo));
    const db = fakeDb({
      // No set/number hit; the exact-name query returns the printing.
      findMany: (args) => (args.where.collectorNumber ? [] : [row]),
    });
    const outcome = await fetchPokemonPrintingsLocal("Alakazam", "", "", db);
    assert.ok(outcome);
    assert.equal(outcome!.status, "found");
    assert.equal(outcome!.status === "found" ? outcome!.printings.length : 0, 1);
  });

  test("a TOTAL local miss returns null — NOT no_candidates — so the caller asks the live API", async () => {
    const db = fakeDb({ findMany: () => [], findUnique: () => null });
    const outcome = await fetchPokemonPrintingsLocal("Charizard", "OBF", "6", db);
    // The whole truth boundary in one assertion: a catalog that lacks the card
    // has NOT concluded the card is missing.
    assert.equal(outcome, null);
  });

  test("a local DB error returns null — fail-open to the live API, never a scan failure", async () => {
    const db = fakeDb({ throwOn: "findMany" });
    const outcome = await fetchPokemonPrintingsLocal("Charizard", "OBF", "6", db);
    assert.equal(outcome, null);
  });

  test("the reported source is 'pokemon' and 'completed' on a hit (our catalog answered)", async () => {
    const row = rowFromPrinting(formatPokemonCard(apiCards.holo));
    const db = fakeDb({ findMany: (args) => (args.where.collectorNumber ? [row] : []) });
    const outcome = await fetchPokemonPrintingsLocal("Alakazam", "BS", "1", db);
    assert.equal(outcome!.sources[0].source, "pokemon");
    assert.equal(outcome!.sources[0].availability, "completed");
  });
});

// ─── 3b. M7: the 20-cap must keep the NEWEST printings ───────────────────────
//
// catalogFetchAllPrintings caps at 20. For a name with more printings than that,
// the cap decides which candidates the user is ever shown — so the ORDER is what
// determines whether the right card is reachable at all, not merely how the list
// looks. This shipped ordering by setName asc, which sorts alphabetically and
// buried the newest sets: a real Vulpix from Mega Evolution (me1-138) landed at
// position 21+ behind "McDonald's Collection 2016" and could not be picked.
// Across the production catalog that hid a recent printing for 131 of the 134
// names with 20+ printings. These tests pin the newest-first contract so the
// regression cannot return silently.

describe("catalogFetchAllPrintings — newest-first ordering (M7)", () => {
  test("orders by set release date DESC before anything else", async () => {
    const db = fakeDb({ findMany: () => [] });
    await catalogFetchAllPrintings("Vulpix", db);
    const orderBy = (db as any).lastArgs?.orderBy;
    assert.ok(Array.isArray(orderBy), "expected an ordered (array) orderBy");
    assert.deepEqual(
      orderBy[0],
      { setReleaseDate: { sort: "desc", nulls: "last" } },
      "recency must be the PRIMARY sort key — a secondary key cannot rescue a card the cap already dropped",
    );
  });

  test("still caps at 20 — the cap is the live-path contract, only the order changed", async () => {
    const db = fakeDb({ findMany: () => [] });
    await catalogFetchAllPrintings("Vulpix", db);
    assert.equal((db as any).lastArgs?.take, 20);
  });

  test("a set with no known release date sorts last, not first", async () => {
    // nulls:"last" is the truth boundary here — an unknown release date must
    // never be treated as "brand new" and displace a printing we can date.
    const db = fakeDb({ findMany: () => [] });
    await catalogFetchAllPrintings("Vulpix", db);
    assert.equal((db as any).lastArgs?.orderBy[0].setReleaseDate.nulls, "last");
  });
});

// ─── 4. The flag ships OFF ────────────────────────────────────────────────────

describe("CATALOG_LOCAL_ENABLED — off unless explicitly enabled", () => {
  test("test-controlled flag-off env is OFF — independent of local .env", () => {
    // The existing candidate-truth / printing-lookup suites run in this same
    // flag-off env and exercise the live Pokémon paths; their passing is the
    // byte-identical-when-off guarantee. This just asserts the controlled state.
    assert.equal(CATALOG_LOCAL_ENABLED, process.env.CATALOG_LOCAL_ENABLED === "1");
    assert.equal(CATALOG_LOCAL_ENABLED, false);
  });
});
