import assert from "node:assert/strict";
import { test } from "node:test";
import { matchListing, parsePokemonSales } from "@/lib/pricing/pokemon-sales";
import { priceIdentity } from "@/lib/pricing/model";
import { parseTcgDex } from "@/lib/pricing/providers";
import { valueHoldings } from "@/lib/pricing/valuation";

const identity = priceIdentity("POKEMON", "test-3")!;
const at = "2025-04-10T12:00:00Z";
const fixture = {
  name: "Test",
  id: "test-3",
  localId: "3",
  set: { id: "test", name: "Test Set" },
  pricing: {
    tcgplayer: {
      unit: "USD",
      updated: at,
      holofoil: { productId: 81, marketPrice: 12, lowPrice: 15 },
      "reverse-holofoil": { productId: 81, marketPrice: 21, lowPrice: 18 },
    },
  },
};
const dex = parseTcgDex(fixture, identity, at);
const [holo, reverse] = dex.variants;
const prices = {
  name: "Test #3",
  set_name: "Pokemon Test Set",
  currency: "USD",
  tcgplayer_id: "81",
  pokeinvest_id: "pi_1",
  graded: [
    {
      grader: "PSA",
      grade: "9",
      median_usd: 50,
      basis: "median",
      sales: 6,
      newest_sale: { date: "2025-04-09" },
    },
    {
      grader: "PSA",
      grade: "10",
      median_usd: 100,
      basis: "last",
      sales: 1,
      newest_sale: { date: "2025-04-03" },
    },
  ],
  ungraded: { by_condition: { lightly_played: { sales: 8, median_usd: 9, newest_sale_date: "2025-04-02" } } },
};
test("TCGdex checks exact card, date, currency and finishing identifiers", () => {
  assert.deepEqual(
    dex.quotes.map((q) => [q.variant, q.market]),
    [
      ["holofoil", 12],
      ["reverseholofoil", 21],
    ],
  );
  assert.throws(() => parseTcgDex({ ...fixture, localId: "4" }, identity, at));
  for (const invalid of [{ unit: "EUR" }, { updated: "2025-04-31" }, { updated: undefined }]) {
    assert.throws(() =>
      parseTcgDex(
        { ...fixture, pricing: { tcgplayer: { ...fixture.pricing.tcgplayer, ...invalid } } },
        identity,
        at,
      ),
    );
  }
});
test("the same TCGplayer product can have separate printings", () => {
  assert.ok(matchListing(prices, holo));
  assert.equal(matchListing(prices, reverse), null);
  assert.ok(matchListing({ ...prices, name: "Test [Reverse Holo] #3" }, reverse));
  for (const invalid of [
    { tcgplayer_id: "23" },
    { currency: "CAD" },
    { name: "Test #4" },
    { set_name: "Test Set 2" },
  ]) {
    assert.equal(matchListing({ ...prices, ...invalid }, holo), null);
  }
  assert.equal(matchListing(prices, { ...holo, language: "ja" }), null);
});
test("exclude mismatched sales, outliers, unsupported grades and last-only quotes", () => {
  const sale = { date: "2025-04-09", price_usd: 7, status: "counted", sale_id: "ps_1", title: "Test LP" };
  const raw = {
    ...prices,
    sales: [
      sale,
      { ...sale, status: "ignored" },
      { ...sale, outlier: true },
      { ...sale, price_usd: 0 },
      { ...sale, title: "Test reverse holo" },
      { ...sale, grader: "PSA", grade: "9.5" },
    ],
  };
  const history = {
    ...prices,
    grades: { "PSA 10": [{ date: "2025-04-01", basis: "last", price_usd: 100, sales: 1 }] },
  };
  const data = parsePokemonSales(holo, prices, raw, history, at);
  assert.equal(data.partial, false);
  assert.equal(parsePokemonSales(holo, prices, null, history, at).partial, true);
  assert.deepEqual(
    data.quotes.map((q) => [q.grade, q.condition, q.market]),
    [
      ["9", null, 50],
      [null, "LP", 9],
    ],
  );
  assert.equal(data.sales?.length, 1);
  assert.equal(data.sales?.[0].condition, "LP");
  assert.equal(data.history?.[0].quotes[0].market, 100);
  assert.equal(parsePokemonSales(holo, prices, { ...raw, pokeinvest_id: "pi_2" }, null, at).sales?.length, 0);
});
test("finish prices are reference only until ownership is confirmed and stale observations are excluded", () => {
  const holding = {
    id: "1",
    cardId: "2",
    quantity: 1,
    card: { name: "Test", game: "POKEMON" },
    condition: null,
    pricingLots: [],
  };
  const market = new Map([["2", { identity, data: dex }]]);
  const pending = valueHoldings([holding], market);
  assert.deepEqual(pending.totals, {});
  assert.deepEqual(pending.entries["1"].finishRange, { low: 12, high: 21, currency: "USD" });
  const confirmed = {
    ...holding,
    pricingLots: [
      { quantity: 1, variant: reverse.id, grade: null, grader: null, condition: null, certification: null },
    ],
  };
  assert.deepEqual(valueHoldings([confirmed], market).totals, { USD: 21 });
  const stale = new Map([
    ["2", { identity, data: { ...dex, quotes: dex.quotes.map((q) => ({ ...q, stale: true })) } }],
  ]);
  assert.deepEqual(valueHoldings([confirmed], stale).totals, {});
  assert.equal(valueHoldings([holding], stale).entries["1"].finishRange, undefined);
});
