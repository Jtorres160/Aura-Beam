import { createHash } from "node:crypto";
import {
  DAY,
  gradeFor,
  isGrader,
  type Condition,
  type MarketQuote,
  type PricingIdentity,
  type PricingVariant,
  type ProviderQuotes,
  type Sale,
} from "@/lib/pricing/model";
import {
  object,
  PriceSourceError,
  pricingJson,
  sourceDate,
  type PricingAdapter,
} from "@/lib/pricing/providers";

type Product = NonNullable<PricingVariant["product"]>;
type Listing = { product: Product; variant: string; name: string; id: string };
const positive = (n: unknown): n is number => typeof n === "number" && n > 0 && Number.isFinite(n);
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const list = (a: unknown) => (Array.isArray(a) ? a.map(object).filter((item) => item !== null) : []);
const conditions = new Map<string, Condition>([
  ["near_mint", "NM"],
  ["lightly_played", "LP"],
  ["moderately_played", "MP"],
  ["heavily_played", "HP"],
  ["damaged", "DMG"],
]);

// The vendor id alone can describe both finishes. Check the exact product AND
// printing label on every response before assigning prices, sales or history.
export function matchListing(raw: unknown, option: PricingVariant): Listing | null {
  const record = object(raw);
  const product = option.product;
  if (
    !record ||
    !product ||
    option.language !== "en" ||
    record.currency !== "USD" ||
    String(record.tcgplayer_id) !== product.id ||
    typeof record.set_name !== "string" ||
    fold(record.set_name.replace(/^Pokemon /i, "")) !== fold(product.set) ||
    typeof record.pokeinvest_id !== "string" ||
    !/^pi_\d+$/.test(record.pokeinvest_id)
  )
    return null;
  const suffix = option.id === "reverseholofoil" ? " [Reverse Holo]" : "";
  if (!suffix && !product.primary) return null;
  const name = product.name + suffix + " #" + product.number;
  if (record.name !== name) return null;
  return { product, name, variant: option.id, id: record.pokeinvest_id };
}

function checked(raw: unknown, option: PricingVariant, listing: Listing) {
  return matchListing(raw, option)?.id === listing.id ? object(raw) : null;
}

export function parsePokemonSales(
  option: PricingVariant,
  prices: unknown,
  sales: unknown,
  history: unknown,
  at: string,
): ProviderQuotes {
  const listing = matchListing(prices, option);
  if (!listing) throw new PriceSourceError("invalid");
  const record = object(prices)!;
  const source = "PokeInvest";
  const base: MarketQuote = {
    source,
    variant: option.id,
    match: listing.name + " · " + listing.product.set + " · " + listing.id,
    condition: null,
    grade: null,
    grader: null,
    currency: "USD",
    market: null,
    listingLow: null,
    observedAt: at,
    sourceUpdatedAt: null,
  };
  if (typeof record.page_url === "string" && record.page_url.startsWith("https://www.pokeinvest.io/card/"))
    base.sourceUrl = record.page_url;
  const quotes: MarketQuote[] = [];
  for (const row of list(record.graded)) {
    if (
      !isGrader(row.grader) ||
      row.basis !== "median" ||
      !positive(row.sales) ||
      row.sales < 3 ||
      !positive(row.median_usd)
    )
      continue;
    const grade = gradeFor(row.grader, row.grade);
    const sale = sourceDate(object(row.newest_sale)?.date);
    if (!grade || !sale || Date.parse(at) - Date.parse(sale) > 180 * DAY) continue;
    quotes.push({
      ...base,
      grader: row.grader,
      grade,
      market: row.median_usd,
      match: base.match + " · median of " + row.sales + " sales · latest " + sale.slice(0, 10),
    });
  }
  for (const [key, condition] of conditions) {
    const row = object(object(object(record.ungraded)?.by_condition)?.[key]);
    const sale = sourceDate(row?.newest_sale_date);
    if (
      !row ||
      !sale ||
      !positive(row.sales) ||
      row.sales < 3 ||
      !positive(row.median_usd) ||
      Date.parse(at) - Date.parse(sale) > 90 * DAY
    )
      continue;
    quotes.push({
      ...base,
      condition,
      market: row.median_usd,
      match: base.match + " · median of " + row.sales + " sales · latest " + sale.slice(0, 10),
    });
  }
  const transactions: Sale[] = [];
  for (const row of list(checked(sales, option, listing)?.sales)) {
    const soldAt = sourceDate(row.date);
    if (
      !soldAt ||
      row.status !== "counted" ||
      row.outlier === true ||
      !positive(row.price_usd) ||
      typeof row.sale_id !== "string" ||
      !/^ps_\d+$/.test(row.sale_id)
    )
      continue;
    const grader = isGrader(row.grader) ? row.grader : null;
    const grade = grader && gradeFor(grader, row.grade);
    if ((row.grader != null || row.grade != null) && !grade) continue;
    const title = typeof row.title === "string" ? row.title : "";
    if (option.id !== "reverseholofoil" && /\b(rev|reverse)\b/i.test(title)) continue;
    const condition = !grader
      ? ([...conditions].find(
          ([key, abbr]) =>
            title.toLowerCase().includes(key.replaceAll("_", " ")) ||
            new RegExp("\\b" + abbr + "\\b", "i").test(title),
        )?.[1] ?? null)
      : null;
    const url = typeof row.url === "string" && /^https:\/\/www\.ebay\.com\/itm\/\d+/.exec(row.url)?.[0];
    transactions.push({
      variant: option.id,
      currency: "USD",
      grader,
      grade,
      condition,
      source,
      saleId: row.sale_id,
      amount: row.price_usd,
      soldAt,
      ...(url ? { sourceUrl: url } : {}),
    });
  }
  const byDay = new Map<string, MarketQuote[]>();
  const grades = object(checked(history, option, listing)?.grades);
  for (const [key, points] of Object.entries(grades ?? {})) {
    const [company, level] = key.split(" ");
    const grader = isGrader(company) ? company : null;
    const grade = grader && gradeFor(grader, level);
    if (key !== "RAW" && (!grade || key !== grader + " " + grade)) continue;
    for (const row of list(points)) {
      const date = sourceDate(row.date);
      if (
        !date ||
        !positive(row.price_usd) ||
        !positive(row.sales) ||
        !["last", "median"].includes(String(row.basis))
      )
        continue;
      const values = byDay.get(date) ?? [];
      values.push({ ...base, grader, grade, market: row.price_usd, observedAt: date });
      byDay.set(date, values);
    }
  }
  return {
    variants: [],
    partial: !Array.isArray(checked(sales, option, listing)?.sales) ||
      !object(checked(history, option, listing)?.grades),
    quotes,
    sales: transactions,
    history: [...byDay].map(([at, quotes]) => ({ at, quotes })),
  };
}

// Only fetch on an explicit detail view. A background refresh of a whole
// collection must not exhaust the shared no-key allowance.
export function salesAdapter(identity: PricingIdentity, option: PricingVariant): PricingAdapter | null {
  if (
    identity.game !== "POKEMON" ||
    !option.product ||
    option.language !== "en" ||
    (!option.product.primary && option.id !== "reverseholofoil") ||
    process.env.PRICING_POKEINVEST_ENABLED === "0"
  )
    return null;
  const reverse = option.id === "reverseholofoil";
  const revision = createHash("sha256")
    .update(JSON.stringify([option.id, option.product]))
    .digest("hex")
    .slice(0, 24);
  const key = process.env.POKEINVEST_API_KEY;
  const limit = Number(process.env.PRICING_POKEINVEST_DAILY_LIMIT);
  return {
    id: "pokeinvest",
    revision,
    keepHistory: false,
    refreshMs: DAY,
    maxAgeMs: 3 * DAY,
    freshnessMs: 2 * DAY,
    dailyLimit: key && Number.isSafeInteger(limit) && limit > 0 ? limit : key ? 30 : 50,
    creditsPerRequest: reverse ? 4 : 3,
    spacingMs: 200,
    async lookup(deadline) {
      const get = (path: string) =>
        pricingJson(
          "https://www.pokeinvest.io/api/" + path,
          deadline,
          key ? { "X-API-Key": key } : undefined,
        );
      let prices = await get("prices/" + encodeURIComponent(identity.externalId));
      if (reverse && !matchListing(prices, option)) {
        const label = option.product!.name + " [Reverse Holo] #" + option.product!.number;
        const options = list(object(prices)?.other_printings).filter((item) => item.name === label);
        const id = options[0]?.pokeinvest_id;
        if (options.length !== 1 || typeof id !== "string" || !/^pi_\d+$/.test(id))
          throw new PriceSourceError("invalid");
        prices = await get("prices/" + id);
        if (object(prices)?.pokeinvest_id !== id) throw new PriceSourceError("invalid");
      }
      const listing = matchListing(prices, option);
      if (!listing) throw new PriceSourceError("invalid");
      const [sales, history] = await Promise.allSettled([
        get("sales/" + listing.id),
        get("price-history/" + listing.id),
      ]);
      return parsePokemonSales(
        option,
        prices,
        sales.status === "fulfilled" ? sales.value : null,
        history.status === "fulfilled" ? history.value : null,
        new Date().toISOString(),
      );
    },
  };
}
