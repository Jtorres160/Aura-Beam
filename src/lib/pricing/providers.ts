import { createHash } from "node:crypto";
import { fetchPokemonCardById } from "@/lib/services/pokemon";
import { fetchScryfallCardById } from "@/lib/services/scryfall";
import { displayMarketPrice } from "@/lib/cards/market-price";
import {
  CONDITIONS, gradeFor, isCondition, isCurrency, isGrader, scopeKey, variantLabel,
  type Condition, type HistoricObservation, type MarketQuote, type PricingIdentity, type PricingScope, type ProviderQuotes,
} from "@/lib/pricing/model";

export type ProductMatch = {
  productId: string;
  variant: string;
  productName: string;
  productSet: string;
  language: string;
  evidence: string;
  providerPrinting?: string;
};

export interface PricingAdapter {
  id: string;
  revision: string;
  dailyLimit: number;
  creditsPerRequest?: number;
  budgetId?: string;
  spacingMs: number;
  refreshMs: number;
  maxAgeMs: number;
  freshnessMs?: number;
  keepHistory: boolean;
  lookup: (deadline: number) => Promise<ProviderQuotes>;
  historyLookup?: (deadline: number) => Promise<ProviderQuotes>;
}

export class PriceSourceError extends Error {
  readonly reason: "invalid" | "temporary" | "rate_limited" | "authorization";
  readonly retryMs: number;

  constructor(reason: PriceSourceError["reason"], retryMs = 0) {
    super(reason);
    this.reason = reason;
    this.retryMs = retryMs;
  }
}

type ObjectData = Record<string, unknown>;
export function object(value: unknown): ObjectData | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as ObjectData : null;
}

function requiredObject(value: unknown) {
  const result = object(value);
  if (!result) throw new PriceSourceError("invalid");
  return result;
}

export function sourceDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:[T ][\d:.+-]+Z?)?$/.test(value)) return null;
  const day = Date.parse(value.slice(0, 10));
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== value.slice(0, 10)) return null;
  // Bare datetimes are accepted only with an explicit time zone or date-only.
  if (value.length > 10 && !/(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp <= Date.now() ? new Date(timestamp).toISOString() : null;
}

function money(value: unknown) {
  if (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value)) value = Number(value);
  return displayMarketPrice(value);
}

function scope(variant: string, currency: string): PricingScope {
  return { variant, currency, condition: null, grader: null, grade: null };
}

function quote(key: PricingScope, source: string, match: string, at: string, market: unknown, low?: unknown, updated = null as string | null): MarketQuote {
  return { ...key, source, match, observedAt: at, sourceUpdatedAt: updated, market: money(market), listingLow: money(low) };
}

const scryfallFields = [
  ["nonfoil", "USD", "usd"], ["foil", "USD", "usd_foil"], ["etched", "USD", "usd_etched"],
  ["nonfoil", "EUR", "eur"], ["foil", "EUR", "eur_foil"],
] as const;

export function parseScryfall(payload: unknown, identity: PricingIdentity, at: string): ProviderQuotes {
  const card = requiredObject(payload);
  if (card.id !== identity.externalId || typeof card.set !== "string" || typeof card.collector_number !== "string" ||
    typeof card.lang !== "string" || !Array.isArray(card.finishes)) throw new PriceSourceError("invalid");
  const prices = object(card.prices);
  const language = card.lang.toLowerCase();
  const match = `Scryfall ${card.id} · ${card.set.toUpperCase()} #${card.collector_number} · ${language.toUpperCase()}`;
  const finishes = [...new Set(card.finishes)].filter((finish): finish is string => ["nonfoil", "foil", "etched"].includes(finish));
  return {
    variants: finishes.map((id) => ({ id, language, label: variantLabel(id) })),
    quotes: scryfallFields.filter(([finish]) => finishes.includes(finish))
      .map(([finish, currency, field]) => quote(scope(finish, currency), "Scryfall", match, at, prices?.[field]))
      .filter((item) => item.market !== null),
  };
}

export function pokemonVariant(name: unknown): string | null {
  if (typeof name !== "string" || !/^[a-zA-Z0-9_-]{1,96}$/.test(name)) return null;
  // Keep edition words, finish, and qualifiers. Similar-looking values such as
  // holofoil and unlimitedHolofoil are intentionally distinct.
  return name.toLowerCase();
}

export function parsePokemon(payload: unknown, identity: PricingIdentity, at: string): ProviderQuotes {
  const card = requiredObject(payload);
  const set = object(card.set);
  if (card.id !== identity.externalId || typeof card.number !== "string" ||
    typeof set?.id !== "string" || card.id !== `${set.id}-${card.number}`) throw new PriceSourceError("invalid");
  const tcgplayer = object(card.tcgplayer);
  const match = `Pokémon TCG API ${card.id} · ${set.id} #${card.number} · EN`;
  const variants: ProviderQuotes["variants"] = [];
  const quotes: MarketQuote[] = [];
  for (const [name, raw] of Object.entries(object(tcgplayer?.prices) ?? {})) {
    const id = pokemonVariant(name);
    const price = object(raw);
    if (!id || !price) continue;
    variants.push({ id, language: "en", label: variantLabel(id) });
    const point = quote(scope(id, "USD"), "TCGplayer via Pokémon TCG API", match, at, price.market, price.low,
      sourceDate(typeof tcgplayer?.updatedAt === "string" ? tcgplayer.updatedAt.replaceAll("/", "-") : tcgplayer?.updatedAt));
    if (point.market !== null || point.listingLow !== null) quotes.push(point);
  }
  return { variants, quotes: uniqueScopes(quotes) };
}

// TCGdex uses hyphenated finish names. Never strip edition qualifiers to make a match.
export function parseTcgDex(payload: unknown, identity: PricingIdentity, at: string): ProviderQuotes {
  const card = requiredObject(payload);
  const set = requiredObject(card.set);
  const prices = requiredObject(object(card.pricing)?.tcgplayer);
  const updated = sourceDate(prices.updated);
  if (identity.game !== "POKEMON" || card.id !== identity.externalId ||
      card.id !== `${set.id}-${card.localId}` || typeof card.name !== "string" ||
      typeof set.name !== "string" || typeof card.localId !== "string" ||
      prices.unit !== "USD" || !updated) throw new PriceSourceError("invalid");
  const variants: ProviderQuotes["variants"] = [];
  const quotes: MarketQuote[] = [];
  const finishes = [["normal","normal"],["holofoil","holofoil"],["reverse-holofoil","reverseholofoil"]] as const;
  const primary = Object.keys(prices).filter(k => k !== "reverse-holofoil" && object(prices[k]));
  for (const [key,id] of finishes) {
    const row = object(prices[key]);
    if (!row || !Number.isSafeInteger(row.productId) || Number(row.productId) < 1) continue;
    const product = { id: String(row.productId), name: card.name, set: set.name, number: card.localId,
      primary: primary.length === 1 && primary[0] === key };
    const match = `TCGdex ${card.id} · ${set.name} #${card.localId} · EN · TCGplayer ${product.id}`;
    const value = quote(scope(id, "USD"), "TCGplayer via TCGdex", match, at, row.marketPrice, row.lowPrice, updated);
    value.sourceUrl = "https://www.tcgplayer.com/product/" + product.id;
    variants.push({ id, label: variantLabel(id), language:"en", product });
    if (value.market !== null || value.listingLow !== null) quotes.push(value);
  }
  return { variants, quotes };
}

function uniqueScopes(quotes: MarketQuote[]) {
  const counts = new Map<string, number>();
  for (const item of quotes) {
    const key = scopeKey(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return quotes.filter((item) => counts.get(scopeKey(item)) === 1);
}

function scrydexQuote(raw: unknown, variant: string, match: string, at: string, updated: string | null) {
  const price = object(raw);
  if (!price || !isCurrency(price.currency) || (price.is_perfect ?? false) !== false ||
    (price.is_signed ?? false) !== false || (price.is_error ?? false) !== false) return null;
  const key = scope(variant, price.currency);
  if (price.type === "graded" && isGrader(price.company)) {
    key.grader = price.company;
    key.grade = gradeFor(price.company, price.grade);
    if (!key.grade) return null;
  } else if (price.type === "raw" && (isCondition(price.condition) || price.condition === "DM")) {
    key.condition = price.condition === "DM" ? "DMG" : price.condition;
  } else return null;

  const result = quote(key, "Scrydex", match, at, price.market, undefined, updated);
  const trends = object(price.trends);
  for (const days of [7, 30, 90] as const) {
    const change = object(trends?.[`days_${days}`])?.percent_change;
    if (typeof change === "number" && Number.isFinite(change)) (result.changes ??= {})[days] = change;
  }
  return result.market === null ? null : result;
}

export function parseScrydex(payload: unknown, identity: PricingIdentity, at: string): ProviderQuotes {
  const card = requiredObject(requiredObject(payload).data);
  const expansion = object(card.expansion);
  if (card.id !== identity.externalId || card.language_code !== "EN" || typeof card.number !== "string" ||
    typeof expansion?.id !== "string" || card.id !== `${expansion.id}-${card.number}` ||
    !Array.isArray(card.variants)) throw new PriceSourceError("invalid");

  const variants: ProviderQuotes["variants"] = [];
  const quotes: MarketQuote[] = [];
  const match = `Scrydex ${card.id} · ${expansion.id} #${card.number} · EN`;
  for (const raw of card.variants) {
    const option = object(raw);
    const id = pokemonVariant(option?.name);
    if (!id) continue;
    variants.push({ id, language: "en", label: variantLabel(id) });
    if (!Array.isArray(option?.prices)) continue;
    for (const price of option.prices) {
      const entry = scrydexQuote(price, id, match, at, sourceDate(object(price)?.updated_at));
      if (entry) quotes.push(entry);
    }
  }
  const uniqueVariants = variants.filter((option, _, all) => all.filter((other) => other.id === option.id).length === 1);
  return { variants: uniqueVariants, quotes: uniqueScopes(quotes).filter((item) => uniqueVariants.some((option) => option.id === item.variant)) };
}

export function parsePriceCharting(payload: unknown, mapping: ProductMatch, at: string): ProviderQuotes {
  const product = requiredObject(payload);
  if (product.status !== "success" || String(product.id) !== mapping.productId ||
    product["product-name"] !== mapping.productName || product["console-name"] !== mapping.productSet) {
    throw new PriceSourceError("invalid");
  }
  const toDollars = (cents: unknown) => typeof cents === "number" && Number.isSafeInteger(cents) ? cents / 100 : null;
  const key = scope(mapping.variant, "USD");
  const match = `Reviewed product #${mapping.productId} · ${mapping.productSet} · ${mapping.productName} · ${mapping.language.toUpperCase()} · ${mapping.evidence}`;
  return {
    variants: [{ id: mapping.variant, label: variantLabel(mapping.variant), language: mapping.language }],
    quotes: [
      quote(key, "PriceCharting", match, at, toDollars(product["loose-price"])),
      quote({ ...key, grader: "PSA", grade: "10" }, "PriceCharting", match, at, toDollars(product["manual-only-price"])),
    ].filter((item) => item.market !== null)
      .map((item) => ({ ...item, sourceUrl: `https://www.pricecharting.com/game/${encodeURIComponent(mapping.productId)}` })),
  };
}

function recordCondition(value: unknown): Condition | null {
  if (isCondition(value)) return value;
  const entry = Object.entries(CONDITIONS).find(([, label]) => label === value);
  return entry ? entry[0] as Condition : null;
}

function ebaySaleId(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !["ebay.com", "www.ebay.com"].includes(url.hostname) ||
      url.username || url.password || url.port) return null;
    return /^\/itm\/(?:[^/]+\/)?(\d{9,16})\/?$/.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

function tcgMatch(mapping: ProductMatch) {
  return `Reviewed TCG API card #${mapping.productId} · ${mapping.productSet} · ${mapping.productName} · ${mapping.providerPrinting} · ${mapping.language.toUpperCase()} · ${mapping.evidence}`;
}

function parseNamedGrade(value: unknown) {
  const match = typeof value === "string" ? /^(PSA|BGS|CGC) (\d{1,2}(?:\.5)?)$/.exec(value) : null;
  if (!match || !isGrader(match[1]) || !gradeFor(match[1], match[2])) return null;
  return { grader: match[1], grade: match[2] };
}

export function parseTcgApi(payload: unknown, mappings: ProductMatch[], at: string): ProviderQuotes {
  const data = requiredObject(payload).data;
  if (!Array.isArray(data) && !object(data)) throw new PriceSourceError("invalid");
  const prices = (Array.isArray(data) ? data : [data]).map(requiredObject);
  const productId = mappings[0].productId;
  if (prices.some((price) => String(price.card_id) !== productId)) throw new PriceSourceError("invalid");
  const variants: ProviderQuotes["variants"] = [];
  const quotes: MarketQuote[] = [];
  const sales: NonNullable<ProviderQuotes["sales"]> = [];
  for (const mapping of mappings) {
    const results = prices.filter((price) => price.printing === mapping.providerPrinting);
    if (!mapping.providerPrinting || results.length !== 1) continue;
    const price = results[0];
    const key = scope(mapping.variant, "USD");
    variants.push({ id: mapping.variant, language: mapping.language, label: variantLabel(mapping.variant) });
    const evidence = tcgMatch(mapping);
    const updated = sourceDate(price.market_price_as_of);
    const raw = quote(key, "TCG API · TCGplayer", evidence, at, updated ? price.market_price : null, price.low_price,
      updated ?? sourceDate(price.last_updated_at));
    if (raw.market !== null || raw.listingLow !== null) quotes.push(raw);

    const ebay = object(price.ebay);
    const sourceUpdatedAt = sourceDate(ebay?.as_of);
    if (!sourceUpdatedAt || !Array.isArray(ebay?.sales)) continue;
    for (const record of ebay.sales) {
      const item = object(record);
      if (!item || (item.currency != null && item.currency !== "USD")) continue;
      const saleId = ebaySaleId(item.url);
      const amount = money(item.price);
      const soldAt = sourceDate(item.sold_date);
      if (!saleId || !amount || !soldAt || soldAt.slice(0, 10) > sourceUpdatedAt.slice(0, 10)) continue;
      const sale = { ...key };
      if (item.grade === null) {
        sale.condition = recordCondition(item.condition);
        if (item.condition != null && sale.condition === null) continue;
      } else {
        const graded = parseNamedGrade(item.grade);
        if (!graded) continue;
        Object.assign(sale, graded);
      }
      sales.push({ ...sale, saleId, amount, soldAt, sourceUpdatedAt, source: "TCG API · eBay",
        sourceUrl: `https://www.ebay.com/itm/${saleId}` });
    }
  }
  return { variants, quotes: uniqueScopes(quotes), sales };
}

export function parseTcgApiHistory(payload: unknown, mappings: ProductMatch[]): HistoricObservation[] {
  const data = requiredObject(payload).data;
  if (!Array.isArray(data)) throw new PriceSourceError("invalid");
  const byDate = new Map<string, MarketQuote[]>();
  for (const point of data) {
    const row = object(point);
    const at = sourceDate(row?.date);
    if (!at || !row) continue;
    const mapping = mappings.find((match) => match.providerPrinting === row.printing);
    if (!mapping || (row.card_id != null && String(row.card_id) !== mapping.productId)) continue;
    const scopeKey = scope(mapping.variant, "USD");
    const match = tcgMatch(mapping);
    const quotes = byDate.get(at) ?? [];
    const raw = quote(scopeKey, "TCG API · TCGplayer", match, at, row.market_price);
    if (raw.market !== null) quotes.push(raw);
    const ebay = object(row.ebay);
    // The source marks carried-forward reads with an older as_of. Keep days
    // with a complete observation, and leave partial/carry-forward days open.
    if (ebay && (ebay.as_of == null || sourceDate(ebay.as_of) === at)) {
      const source = "TCG API · eBay 30-day sold median";
      if (ebay.days === 30 && typeof ebay.sales_30d === "number" && ebay.sales_30d > 0 && money(ebay.median_30d)) {
        quotes.push(quote(scopeKey, source, match, at, ebay.median_30d));
      }
      if (ebay.graded_days === 30) {
        for (const [grade, raw] of Object.entries(object(ebay.graded) ?? {})) {
          const graded = parseNamedGrade(grade);
          const stats = object(raw);
          if (graded && typeof stats?.sales_30d === "number" && stats.sales_30d > 0 && money(stats.median_30d)) {
            quotes.push(quote({ ...scopeKey, ...graded }, source, match, at, stats.median_30d));
          }
        }
      }
    }
    byDate.set(at, quotes);
  }
  // Source forms can have two metrics with the same scope. Collapse duplicates
  // only within the same source and identity.
  return [...byDate.entries()].map(([at, quotes]) => ({
    at, quotes: quotes.filter((quote, _, all) => all.filter((other) =>
      other.source === quote.source && other.match === quote.match && scopeKey(other) === scopeKey(quote)).length === 1),
  }));
}

export async function pricingJson(url: string, deadline: number, headers?: Record<string, string>) {
  const timeout = Math.min(2_000, deadline - Date.now());
  if (timeout < 1) throw new PriceSourceError("temporary");
  let response: Response;
  try {
    response = await fetch(url, { headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeout) });
  } catch {
    throw new PriceSourceError("temporary");
  }
  if (response.status === 429) {
    const value = response.headers.get("Retry-After");
    const wait = value && /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value ?? "") - Date.now();
    const reset = Date.parse(response.headers.get("X-RateLimit-Reset") ?? "") - Date.now();
    throw new PriceSourceError("rate_limited", Math.max(60_000, Number.isFinite(wait) ? wait : 0, Number.isFinite(reset) ? reset : 0));
  }
  if (response.status === 401 || response.status === 403) throw new PriceSourceError("authorization");
  if (!response.ok) throw new PriceSourceError(response.status >= 500 ? "temporary" : "invalid");
  try {
    return await response.json() as unknown;
  } catch {
    throw new PriceSourceError("invalid");
  }
}

const hour = 3_600_000;
const nativeBudget = { maxAttempts: 1, timeoutMs: 2_000 };
const paidDefaults = { refreshMs: 12 * hour, maxAgeMs: 72 * hour, freshnessMs: 48 * hour, keepHistory: false };
const nativeDefaults = { refreshMs: 12 * hour, maxAgeMs: 7 * 24 * hour, freshnessMs: 48 * hour, keepHistory: true, revision: "1" };

function configuredLimit(value: string | undefined, fallback: number) {
  const limit = Number(value);
  return Number.isSafeInteger(limit) && limit > 0 && limit <= 100_000 ? limit : fallback;
}

export function priceAdapters(identity: PricingIdentity, mappings: ProductMatch[], tcgMappings: ProductMatch[] = []): PricingAdapter[] {
  const adapters: PricingAdapter[] = [];
  if (identity.game === "MTG") adapters.push({
    ...nativeDefaults, id: "scryfall", dailyLimit: 4_000, spacingMs: 125,
    lookup: async (deadline) => parseScryfall(
      await fetchScryfallCardById(identity.externalId, { ...nativeBudget, deadline }), identity, new Date().toISOString()),
  });
  if (identity.game === "POKEMON") {
    if (process.env.PRICING_POKEMON_LEGACY !== "0") adapters.push({
      ...nativeDefaults, id: "pokemon-tcg", dailyLimit: process.env.POKEMON_TCG_API_KEY ? 3_000 : 800, spacingMs: 500,
      lookup: async (deadline) => parsePokemon(
        await fetchPokemonCardById(identity.externalId, { ...nativeBudget, deadline }), identity, new Date().toISOString()),
    });
    if (process.env.PRICING_TCGDEX_ENABLED !== "0") adapters.push({
      ...nativeDefaults, id: "tcgdex", dailyLimit: 2500, spacingMs: 200,
      lookup: async deadline => parseTcgDex(
        await pricingJson("https://api.tcgdex.net/v2/en/cards/" + encodeURIComponent(identity.externalId), deadline),
        identity, new Date().toISOString()),
    });
    const key = process.env.SCRYDEX_API_KEY;
    const team = process.env.SCRYDEX_TEAM_ID;
    if (key && team && process.env.PRICING_SCRYDEX_ENABLED === "1") adapters.push({
      ...paidDefaults, id: "scrydex", revision: "1", keepHistory: process.env.PRICING_SCRYDEX_HISTORY === "1",
      dailyLimit: configuredLimit(process.env.PRICING_SCRYDEX_DAILY_LIMIT, 100), spacingMs: 1_500,
      lookup: async (deadline) => {
        const url = `https://api.scrydex.com/pokemon/v1/cards/${encodeURIComponent(identity.externalId)}?include=prices&casing=snake`;
        const payload = await pricingJson(url, deadline, { "X-Api-Key": key, "X-Team-ID": team });
        return parseScrydex(payload, identity, new Date().toISOString());
      },
    });
  }
  const token = process.env.PRICECHARTING_API_TOKEN;
  if (token && process.env.PRICING_PRICECHARTING_ENABLED === "1") {
    for (const mapping of mappings) {
      const revision = createHash("sha256").update(JSON.stringify(mapping)).digest("hex").slice(0, 24);
      adapters.push({
        ...paidDefaults, id: "pricecharting", revision, spacingMs: 1_050,
        dailyLimit: configuredLimit(process.env.PRICING_PRICECHARTING_DAILY_LIMIT, 500),
        keepHistory: process.env.PRICING_PRICECHARTING_HISTORY === "1",
        lookup: async (deadline) => {
          const query = new URLSearchParams({ id: mapping.productId, t: token });
          const payload = await pricingJson(`https://www.pricecharting.com/api/product?${query}`, deadline);
          return parsePriceCharting(payload, mapping, new Date().toISOString());
        },
      });
    }
  }
  const tcgKey = process.env.TCG_API_KEY;
  if (tcgKey && process.env.PRICING_TCG_API_ENABLED === "1") {
    const byProduct = new Map<string, ProductMatch[]>();
    for (const mapping of tcgMappings) {
      if (!/^\d{1,12}$/.test(mapping.productId) || !mapping.providerPrinting) continue;
      const group = byProduct.get(mapping.productId) ?? [];
      group.push(mapping);
      byProduct.set(mapping.productId, group);
    }
    for (const [id, group] of byProduct) {
      const revision = createHash("sha256").update(JSON.stringify(group)).digest("hex").slice(0, 24);
      adapters.push({
        ...paidDefaults, id: "tcg-api", revision, spacingMs: 500, freshnessMs: 72 * hour,
        keepHistory: true, creditsPerRequest: 2,
        dailyLimit: configuredLimit(process.env.PRICING_TCG_API_DAILY_CREDITS, 200),
        lookup: async (deadline) => {
          const payload = await pricingJson(`https://api.tcgapi.dev/v1/cards/${id}/prices?include=ebay_sales`, deadline, { "X-API-Key": tcgKey });
          return parseTcgApi(payload, group, new Date().toISOString());
        },
        historyLookup: async (deadline) => {
          const payload = await pricingJson(`https://api.tcgapi.dev/v1/cards/${id}/history?range=all&include=ebay`, deadline, { "X-API-Key": tcgKey });
          return { variants: [], quotes: [], history: parseTcgApiHistory(payload, group) };
        },
      });
    }
  }
  return adapters;
}

export function cacheKey(identity: PricingIdentity, adapter: PricingAdapter) {
  return `${identity.key}:${adapter.id}:${adapter.revision}`;
}
