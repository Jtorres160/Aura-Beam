import assert from "node:assert/strict";
import { test } from "node:test";
import { historySeries, snapshotChanges, summarizeSales } from "@/lib/pricing/analytics";
import { convertTotalsToUsd, parseReferenceRates } from "@/lib/pricing/exchange";
import { DAY, parseHoldingLots, priceIdentity, type HoldingLot, type MarketQuote, type Sale } from "@/lib/pricing/model";
import {
  parsePokemon, parsePriceCharting, parseScrydex, parseScryfall, parseTcgApi, sourceDate,
} from "@/lib/pricing/providers";
import { valueHoldings } from "@/lib/pricing/valuation";
import { redactImageData } from "@/lib/observability/sentry-options";

const at = "2026-11-19T21:00:00.000Z";
const now = Date.parse(at);
const magic = priceIdentity("MTG", "e768c957-3a1f-42f5-853a-96942f645df5")!;
const pokemon = priceIdentity("POKEMON", "base1-4")!;
const ygo = priceIdentity("YUGIOH", "89631139")!;

test("Scryfall scopes quotes to a UUID, verified finish and native currency", () => {
  const data = { id: magic.externalId, name: "Lightning Bolt", set: "m11", collector_number: "149", lang: "en",
    finishes: ["nonfoil", "foil"], prices: { usd: "1.02", eur: "1.23", usd_foil: "4.56", usd_etched: "7.89", tix: "9" } };
  const result = parseScryfall(data, magic, at);
  assert.deepEqual(result.quotes.map(({ variant, currency, market }) => [variant, currency, market]), [
    ["nonfoil", "USD", 1.02], ["foil", "USD", 4.56], ["nonfoil", "EUR", 1.23],
  ]);
  assert.throws(() => parseScryfall({ ...data, id: "4aedc5be-05a9-44b4-ab28-ef0084a320d8", set: "m10" }, magic, at), /invalid/);
});

test("Pokémon variants keep first edition, reverse and regular prices separate", () => {
  const data = {
    id: "base1-4", name: "Charizard", number: "4", set: { id: "base1" },
    tcgplayer: { updatedAt: "2026/11/18", prices: {
      "1stEditionHolofoil": { market: 1000, low: 850 }, holofoil: { market: 50, mid: 55 },
      reverseHolofoil: { low: 4, market: 0 },
    } },
  };
  const prices = parsePokemon(data, pokemon, at).quotes;
  assert.deepEqual(prices.map(({ variant, market, listingLow }) => [variant, market, listingLow]), [
    ["1steditionholofoil", 1000, 850], ["holofoil", 50, null], ["reverseholofoil", null, 4],
  ]);
  assert.equal(prices[0].sourceUpdatedAt, "2026-11-18T00:00:00.000Z");
  assert.throws(() => parsePokemon({ ...data, id: "base4-4", set: { id: "base4" } }, pokemon, at), /invalid/);
  assert.equal(sourceDate("2026-02-30"), null);
});

test("Scrydex only returns independently priced exact grades and conditions", () => {
  const raw = { type: "raw", condition: "LP", currency: "USD", market: 5.75, low: 2, trends: { days_7: { percent_change: -9 } } };
  const psa = { type: "graded", company: "PSA", grade: 9, market: 51, currency: "USD" };
  const data = { id: "base1-4", language_code: "EN", expansion: { id: "base1" }, number: "4", variants: [
    { name: "unlimitedHolofoil", prices: [
      raw, psa, { ...psa, company: "CGC", grade: "9.5", market: 41 }, { ...psa, is_signed: true, market: 400 },
      { ...psa, grade: 10, company: "Mixed", market: 900 }, { ...psa, grade: 10, market: 0 },
    ] },
    { name: "firstEditionShadowlessHolofoil", prices: [{ ...psa, grade: "10", market: 1_600 }] },
  ] };
  const result = parseScrydex({ data }, pokemon, at);
  assert.deepEqual(result.quotes.map(({ variant, grader, grade, condition, market }) => [variant, grader, grade, condition, market]), [
    ["unlimitedholofoil", null, null, "LP", 5.75],
    ["unlimitedholofoil", "PSA", "9", null, 51],
    ["unlimitedholofoil", "CGC", "9.5", null, 41],
    ["firsteditionshadowlessholofoil", "PSA", "10", null, 1_600],
  ]);
  assert.equal(result.quotes[0].listingLow, null);
  assert.equal(result.quotes[0].changes?.[7], -9);
  assert.throws(() => parseScrydex({ data: { ...data, language_code: "JA" } }, pokemon, at), /invalid/);
});

test("reviewed Yu-Gi-Oh! product retains exact edition and only documented PSA-specific fields", () => {
  const mapping = { productId: "573001", variant: "lob-001-1st-edition", productName: "Blue-Eyes White Dragon [1st Edition]",
    productSet: "YuGiOh Legend of Blue Eyes White Dragon", language: "en", evidence: "Fixture review: artwork, LOB-001, edition stamp and rarity." };
  const payload = { status: "success", id: "573001", "product-name": mapping.productName,
    "console-name": mapping.productSet, "loose-price": 530, "graded-price": 8300, "manual-only-price": 25000 };
  const result = parsePriceCharting(payload, mapping, at);
  assert.deepEqual(result.quotes.map(({ grader, grade, market }) => [grader, grade, market]), [
    [null, null, 5.3], ["PSA", "10", 250],
  ]);
  assert.throws(() => parsePriceCharting({ ...payload, "product-name": "Blue-Eyes White Dragon [Unlimited]" }, mapping, at), /invalid/);
});

test("TCG API reads verified sold rows and the accepted offer, with exact printing and grader", () => {
  const mapping = { productId: "1234", variant: "lob-001-1st-edition", productName: "Blue-Eyes White Dragon",
    productSet: "Legend of Blue Eyes White Dragon", language: "en", providerPrinting: "1st Edition", evidence: "Fixture review" };
  const item = { sold_date: "2026-11-17", price: 25, list_price: 50, best_offer: true, grade: "PSA 8",
    url: "https://www.ebay.com/itm/Some-slug/123456789012?tracking=ignore" };
  const price = { card_id: 1234, printing: "1st Edition", market_price: 13, market_price_as_of: "2026-11-18", low_price: 10,
    ebay: { as_of: "2026-11-18", sales: [
      item, { ...item, price: null, url: "https://www.ebay.com/itm/123456789013" },
      { ...item, grade: "CGC 10 Pristine", url: "https://www.ebay.com/itm/123456789014" },
      { ...item, condition: "Lightly Played", grade: null, url: "https://www.ebay.com/itm/123456789015" },
      { ...item, url: "https://ebay.com.example.com/itm/123456789016" },
      { ...item, currency: "EUR", url: "https://www.ebay.com/itm/123456789017" },
    ] } };
  const data = [price, { ...price, printing: "Unlimited", market_price: 1 }];
  const result = parseTcgApi({ data }, [mapping], at);
  assert.equal(result.quotes.length, 1);
  assert.equal(result.quotes[0].market, 13);
  assert.equal(result.quotes[0].listingLow, 10);
  assert.deepEqual(result.sales?.map(({ grader, grade, condition, amount, sourceUrl }) => [grader, grade, condition, amount, sourceUrl]), [
    ["PSA", "8", null, 25, "https://www.ebay.com/itm/123456789012"],
    [null, null, "LP", 25, "https://www.ebay.com/itm/123456789015"],
  ]);
  assert.throws(() => parseTcgApi({ data: [{ ...price, card_id: 5678 }] }, [mapping], at), /invalid/);
  assert.deepEqual(parseTcgApi({ data: [price, price] }, [mapping], at).quotes, []);
});

const base: MarketQuote = { variant: "nonfoil", currency: "USD", condition: null, grader: null, grade: null,
  source: "Scryfall", market: 8, listingLow: null, match: "Reviewed printing", observedAt: at, sourceUpdatedAt: null };

test("sale statistics keep condition, currency, sample, period and grader independent", () => {
  const sale: Sale = { ...base, sourceUpdatedAt: undefined, source: "Test sale feed", saleId: "1", soldAt: "2026-11-18T00:00:00.000Z", amount: 10 };
  const summary = summarizeSales([
    sale, sale, { ...sale, saleId: "2", amount: 20 }, { ...sale, saleId: "3", currency: "EUR", amount: 100 },
    { ...sale, saleId: "4", condition: "MP", amount: 2 },
    { ...sale, saleId: "5", grader: "PSA", grade: "10", amount: 300 },
    { ...sale, saleId: "6", soldAt: "2026-10-18T00:00:00.000Z" },
  ], 7, now);
  assert.equal(summary.length, 4);
  assert.deepEqual(summary.map(({ count, average, median, low, high }) => [count, average, median, low, high]), [
    [2, 15, 15, 10, 20], [1, 100, 100, 100, 100], [1, 2, 2, 2, 2], [1, 300, 300, 300, 300],
  ]);
});

test("history requires a genuine near-window baseline and scoped source", () => {
  const series = historySeries([
    { at: new Date(now - 7 * DAY).toISOString(), quotes: [{ ...base, market: 4 }, { ...base, variant: "foil", market: 12 }] },
    { at, quotes: [base, { ...base, market: null, listingLow: 1 }] },
  ]);
  assert.equal(series.length, 2);
  assert.equal(series[0].points.length, 2);
  assert.deepEqual(snapshotChanges(base, series), { 7: 100 });
  assert.deepEqual(snapshotChanges({ ...base, source: "Other" }, series), {});
});

test("holdings value quantity, exact finish, condition, grade and fresh data", () => {
  const raw: HoldingLot = { quantity: 2, variant: "nonfoil", condition: "LP", grader: null, grade: null, certification: null };
  const slab: HoldingLot = { quantity: 1, variant: "nonfoil", condition: null, grader: "PSA", grade: "10", certification: "12345678" };
  const byCard = new Map([
    ["m", { identity: magic, data: { variants: [{ id: "nonfoil", label: "Nonfoil", language: "en" }], quotes: [
      { ...base, condition: "LP" as const, market: 5 }, { ...base, grader: "PSA" as const, grade: "10", market: 200 },
      { ...base, grader: "CGC" as const, grade: "10", market: 400 }, { ...base, stale: true },
    ] } }],
    ["y", { identity: ygo, data: { variants: [{ id: "nonfoil", label: "Fixture printing", language: "en" }], quotes: [base] } }],
  ]);
  const result = valueHoldings([
    { id: "holding-a", cardId: "m", quantity: 4, condition: null, card: { name: "Lightning Bolt", game: "MTG" }, pricingLots: [raw, slab] },
    { id: "holding-b", cardId: "y", quantity: 2, condition: null, card: { name: "Blue-Eyes White Dragon", game: "YUGIOH" }, pricingLots: [] },
  ], byCard);
  assert.deepEqual(result.totals, { USD: 210 });
  assert.deepEqual(result.raw, { USD: 10 });
  assert.deepEqual(result.graded, { USD: 200 });
  assert.deepEqual(result.verifiedGraded, {});
  assert.equal(result.missingCopies, 3);
  assert.equal(result.cardsMissing, 2);
  assert.equal(result.mostValuable[0].cards[0].id, "holding-a");
  assert.equal(parseHoldingLots([slab, slab]), null);
  assert.equal(parseHoldingLots([{ ...slab, grade: "9.5" }]), null);
  assert.equal(parseHoldingLots([{ ...slab, quantity: 2 }]), null);
  assert.equal(parseHoldingLots([{ ...raw, grade: "10" }]), null);
});

test("EUR-based conversion is dated and fails closed on unknown or stale rates", () => {
  const xml = "<Cube time='2026-11-18'><Cube currency='USD' rate='1.2'/><Cube currency='JPY' rate='180'/></Cube>";
  const rates = parseReferenceRates(xml, now)!;
  assert.deepEqual(convertTotalsToUsd({ USD: 15, EUR: 10, JPY: 1800 }, rates), { amount: 39, date: "2026-11-18" });
  assert.equal(convertTotalsToUsd({ USD: 15, XYZ: 10 }, rates), null);
  assert.equal(parseReferenceRates(xml, now + 8 * DAY), null);
  assert.equal(parseReferenceRates(xml.replace("1.2", "0"), now), null);
});

test("telemetry strips the query-string credential used by PriceCharting", () => {
  const token = "fixture-private-token";
  const result = redactImageData({ request: {
    url: `https://www.pricecharting.com/api/product?id=112&t=${token}`,
    alternate: `https://www.pricecharting.com/api/product?t=${token}&id=112`,
  } });
  assert(!JSON.stringify(result).includes(token));
});
