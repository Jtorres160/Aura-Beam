import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { salesAdapter } from "@/lib/pricing/pokemon-sales";
import { ProviderError } from "@/lib/providers/http";
import { historySeries, snapshotChanges, summarizeSales } from "@/lib/pricing/analytics";
import {
  DAY, gradeFor, isCondition, isGrader, priceIdentity, variantLabel,
  type CardPricing, type HistoricObservation, type PricingIdentity, type ProviderQuotes, type Sale,
} from "@/lib/pricing/model";
import { cacheKey, priceAdapters, PriceSourceError, type PricingAdapter } from "@/lib/pricing/providers";

const LEASE_MS = 20_000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const running = new Map<string, Promise<boolean>>();

type PricingDatabase = typeof prisma;

function storedQuotes(data: Prisma.JsonValue | null): ProviderQuotes | null {
  // Only adapters write this versioned payload. Ignore incompatible cache versions.
  if (!data || typeof data !== "object" || Array.isArray(data) || data.version !== 1 ||
    !Array.isArray(data.variants) || !Array.isArray(data.quotes)) return null;
  return data as unknown as ProviderQuotes;
}

export async function loadPriceTargets(identities: PricingIdentity[], db = prisma) {
  const providers = [
    ...(process.env.PRICING_PRICECHARTING_ENABLED === "1" && process.env.PRICECHARTING_API_TOKEN ? ["pricecharting"] : []),
    ...(process.env.PRICING_TCG_API_ENABLED === "1" && process.env.TCG_API_KEY ? ["tcg-api"] : []),
  ];
  const mappings = identities.length && providers.length
    ? await db.pricingProduct.findMany({ where: { provider: { in: providers }, identity: { in: identities.map((item) => item.key) } },
      orderBy: [{ identity: "asc" }, { provider: "asc" }, { variant: "asc" }] })
    : [];
  const products = new Map<string, typeof mappings>();
  for (const mapping of mappings) {
    const group = products.get(mapping.identity) ?? [];
    group.push(mapping);
    products.set(mapping.identity, group);
  }
  return identities.map((identity) => {
    const matches = products.get(identity.key) ?? [];
    return { identity, adapters: priceAdapters(identity, matches.filter((item) => item.provider === "pricecharting"),
      matches.filter((item) => item.provider === "tcg-api")) };
  });
}

type PriceTarget = Awaited<ReturnType<typeof loadPriceTargets>>[number];

export function includeSales(target: PriceTarget, cached: Map<string, ProviderQuotes>, variants: string[]) {
  const dex = target.adapters.find(a => a.id === "tcgdex");
  if (!dex) return;
  const proofs = cached.get(cacheKey(target.identity, dex))?.variants ?? [];
  for (const proof of proofs) {
    if (!variants.includes(proof.id)) continue;
    const adapter = salesAdapter(target.identity, proof);
    if (adapter) target.adapters.push(adapter);
  }
}

async function takeBudget(adapter: PricingAdapter, db: PricingDatabase) {
  const day = new Date(new Date().toISOString().slice(0, 10));
  const provider = adapter.budgetId ?? adapter.id;
  const units = adapter.creditsPerRequest ?? 1;
  if (units > adapter.dailyLimit) return false;
  const result = await db.$executeRaw`
    INSERT INTO "pricing_provider_budgets" ("provider", "day", "attempts", "usedUnits", "nextAttemptAt")
    VALUES (${provider}, ${day}::date, 1, ${units}, CURRENT_TIMESTAMP + ${adapter.spacingMs} * INTERVAL '1 millisecond')
    ON CONFLICT ("provider") DO UPDATE
    SET "day" = EXCLUDED."day",
      "attempts" = CASE WHEN "pricing_provider_budgets"."day" = EXCLUDED."day"
        THEN "pricing_provider_budgets"."attempts" + 1 ELSE 1 END,
      "usedUnits" = CASE WHEN "pricing_provider_budgets"."day" = EXCLUDED."day"
        THEN "pricing_provider_budgets"."usedUnits" + EXCLUDED."usedUnits" ELSE EXCLUDED."usedUnits" END,
      "nextAttemptAt" = EXCLUDED."nextAttemptAt"
    WHERE "pricing_provider_budgets"."nextAttemptAt" <= CURRENT_TIMESTAMP
      AND ("pricing_provider_budgets"."day" <> EXCLUDED."day"
        OR "pricing_provider_budgets"."usedUnits" + EXCLUDED."usedUnits" <= ${adapter.dailyLimit})
  `;
  return result === 1;
}

function failure(err: unknown) {
  if (err instanceof PriceSourceError) return err;
  if (err instanceof ProviderError) {
    if (err.reason === "rate_limited") return new PriceSourceError("rate_limited", 60_000);
    if (["timeout", "network", "http_error"].includes(err.reason)) return new PriceSourceError("temporary");
    return new PriceSourceError("invalid");
  }
  return new PriceSourceError("temporary");
}

async function runLookup(adapter: PricingAdapter, deadline: number, db: PricingDatabase) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (Date.now() >= deadline || !await takeBudget(adapter, db)) return null;
    let issue: PriceSourceError;
    try {
      return await adapter.lookup(deadline);
    } catch (err) {
      issue = failure(err);
    }
    console.warn("[pricing] source request failed", { provider: adapter.id, outcome: issue.reason });
    if (issue.reason === "rate_limited" || issue.reason === "authorization") {
      const nextAttemptAt = new Date(Date.now() + (issue.retryMs || 15 * 60_000));
      await db.pricingProviderBudget.updateMany({
        where: { provider: adapter.budgetId ?? adapter.id, nextAttemptAt: { lt: nextAttemptAt } }, data: { nextAttemptAt },
      });
    }
    const backoff = Math.max(adapter.spacingMs, 250 * 2 ** attempt) + Math.floor(Math.random() * 150);
    if (issue.reason !== "temporary" || attempt === 1 || Date.now() + backoff + 300 >= deadline) throw issue;
    await wait(backoff);
  }
  return null;
}

async function refresh(identity: PricingIdentity, adapter: PricingAdapter, key: string, deadline: number, db: PricingDatabase) {
  if (Date.now() >= deadline) return false;
  const lease = randomUUID();
  const claimed = await db.$executeRaw`
    INSERT INTO "pricing_cache" ("key", "identity", "refreshAt", "lease")
    VALUES (${key}, ${identity.key}, CURRENT_TIMESTAMP + ${LEASE_MS} * INTERVAL '1 millisecond', ${lease})
    ON CONFLICT ("key") DO UPDATE SET "lease" = EXCLUDED."lease", "refreshAt" = EXCLUDED."refreshAt"
    WHERE "pricing_cache"."refreshAt" <= CURRENT_TIMESTAMP
  `;
  if (claimed !== 1) return false;

  try {
    const result = await runLookup(adapter, deadline, db);
    const now = new Date();
    if (!result) {
      await db.pricingCache.updateMany({ where: { key, lease }, data: { refreshAt: new Date(+now + 30_000), lease: null } });
      return false;
    }
    const data = { version: 1, ...result } as unknown as Prisma.InputJsonValue;
    const updated = await db.$transaction(async (tx) => {
      const write = await tx.pricingCache.updateMany({
        where: { key, lease },
        data: { data, checkedAt: now, lease: null, refreshAt: new Date(+now + (result.partial ? 3_600_000 : adapter.refreshMs)) },
      });
      if (!write.count) return false;
      const observed = result.quotes.filter((item) => item.market !== null &&
        (!item.sourceUpdatedAt || Date.parse(item.sourceUpdatedAt) >= +now - adapter.maxAgeMs));
      if (adapter.keepHistory && observed.length) {
        const day = new Date(now.toISOString().slice(0, 10));
        const quotes = observed as unknown as Prisma.InputJsonValue;
        await tx.pricingObservation.upsert({
          where: { cacheKey_day: { cacheKey: key, day } },
          create: { cacheKey: key, identity: identity.key, day, observedAt: now, quotes },
          update: { observedAt: now, quotes },
        });
      }
      return true;
    });
    return updated;
  } catch (err) {
    const reason = failure(err).reason;
    await db.pricingCache.updateMany({
      where: { key, lease },
      data: { lease: null, refreshAt: new Date(Date.now() + (reason === "invalid" ? 10 * 60_000 : 60_000)) },
    });
    return false;
  }
}

export function refreshAdapter(identity: PricingIdentity, adapter: PricingAdapter, deadline: number, db = prisma) {
  const key = cacheKey(identity, adapter);
  const active = running.get(key);
  if (active) return active;
  const lookup = refresh(identity, adapter, key, deadline, db).finally(() => running.delete(key));
  running.set(key, lookup);
  return lookup;
}

export async function readPriceCache(targets: PriceTarget[], db = prisma, now = Date.now(), quotesOnly = false) {
  const byKey = new Map(targets.flatMap(({ identity, adapters }) =>
    adapters.map((adapter) => [cacheKey(identity, adapter), adapter] as const)));
  const keys = [...byKey.keys()];
  // Collection valuation needs quotes only. Leave potentially large sales and chart payloads in Postgres.
  const rows = !keys.length ? [] : quotesOnly
    ? await db.$queryRaw<{key:string; data:Prisma.JsonValue; checkedAt:Date|null; refreshAt:Date}[]>`
        SELECT "key", "checkedAt", "refreshAt", "data" - 'sales' - 'history' AS data
        FROM "pricing_cache" WHERE "key" IN (${Prisma.join(keys)})`
    : await db.pricingCache.findMany({ where: { key: { in: keys } } });
  const cached = new Map<string, ProviderQuotes>();
  for (const row of rows) {
    const adapter = byKey.get(row.key)!;
    const freshFor = adapter.freshnessMs ?? adapter.refreshMs;
    if (!row.checkedAt || +row.checkedAt < now - adapter.maxAgeMs) continue;
    const data = storedQuotes(row.data);
    if (!data) continue;
    cached.set(row.key, {
      partial: data.partial,
      variants: data.variants,
      sales: data.sales,
      history: data.history,
      quotes: data.quotes.map((quote) => ({
        ...quote,
        stale: +row.checkedAt! < now - freshFor ||
          (quote.sourceUpdatedAt !== null && Date.parse(quote.sourceUpdatedAt) < now - freshFor),
      })),
    });
  }
  return { rows: new Map(rows.map((row) => [row.key, row])), cached };
}

export function mergeTarget(target: PriceTarget, cached: Map<string, ProviderQuotes>): ProviderQuotes {
  const options = new Map<string, ProviderQuotes["variants"][number]>();
  const ambiguous = new Set<string>();
  const quotes: ProviderQuotes["quotes"] = [];
  const sales: Sale[] = [];
  for (const adapter of target.adapters) {
    const value = cached.get(cacheKey(target.identity, adapter));
    if (!value) continue;
    for (const option of value.variants) {
      const other = options.get(option.id);
      if (other && other.language !== option.language) ambiguous.add(option.id);
      options.set(option.id, option);
    }
    quotes.push(...value.quotes);
    sales.push(...(value.sales ?? []));
  }
  // Avoid presenting two updates of the same TCGplayer feed as independent quotes.
  const current = quotes.filter(q => q.source.startsWith("TCGplayer via ") && !q.stale && q.market !== null);
  const filtered = quotes.filter(q => !q.source.startsWith("TCGplayer via ") || !current.some(other =>
    other.variant === q.variant && other.currency === q.currency && other.condition === q.condition &&
    (q.stale || (other.sourceUpdatedAt ?? other.observedAt) > (q.sourceUpdatedAt ?? q.observedAt))));
  return { variants: [...options.values()].filter((option) => !ambiguous.has(option.id)),
    quotes: filtered.filter((quote) => !ambiguous.has(quote.variant)),
    sales: sales.filter((sale) => !ambiguous.has(sale.variant)) };
}

function enabledSalesSources() {
  return (process.env.PRICING_SALES_SOURCES ?? "").split(",").map((source) => source.trim()).filter(Boolean);
}

export async function getPricingHistory(target: PriceTarget, days: number | null, db = prisma, refreshRemote = false) {
  const keys = target.adapters.filter((adapter) => adapter.keepHistory).map((adapter) => cacheKey(target.identity, adapter));
  if (!keys.length) return [];
  const cutoff = days === null ? null : new Date(new Date(Date.now() - days * DAY).toISOString().slice(0, 10));
  const local = db.pricingObservation.findMany({
    where: {
      identity: target.identity.key, cacheKey: { in: keys },
      ...(cutoff ? { day: { gte: cutoff } } : {}),
    },
    orderBy: { day: "asc" },
    select: { day: true, quotes: true },
  });
  const historyTarget = { identity: target.identity, adapters: target.adapters.flatMap((adapter): PricingAdapter[] =>
    adapter.historyLookup ? [{
      ...adapter, id: `${adapter.id}-history`, budgetId: adapter.id, refreshMs: 24 * 3_600_000, keepHistory: false,
      lookup: adapter.historyLookup,
    }] : []) };
  const getRemote = async () => {
    if (refreshRemote) {
      const deadline = Date.now() + 3_000;
      for (const adapter of historyTarget.adapters) await refreshAdapter(target.identity, adapter, deadline, db);
    }
    const { cached } = await readPriceCache([historyTarget], db);
    return [...cached.values()].flatMap((data) => data.history ?? []).filter((point) => !cutoff || Date.parse(point.at) >= +cutoff);
  };
  const supplemental = target.adapters.filter(a => a.id === "pokeinvest");
  const [observations, remote, extra] = await Promise.all([local, historyTarget.adapters.length ? getRemote() : ([] as HistoricObservation[]),
    supplemental.length ? readPriceCache([{identity:target.identity,adapters:supplemental}], db) : null]);
  for (const result of extra?.cached.values() ?? []) {
    remote.push(...(result.history ?? []).filter(point => !cutoff || Date.parse(point.at) >= +cutoff));
  }
  return historySeries([...remote, ...observations.map((row) => ({
    at: row.day.toISOString(), quotes: row.quotes as unknown as ProviderQuotes["quotes"],
  }))]);
}

export async function getCardPricing(target: PriceTarget, days: number, db = prisma): Promise<CardPricing> {
  const { identity, adapters } = target;
  const starting = await readPriceCache([target], db);
  const deadline = Date.now() + 4_900;
  const due = adapters.filter((adapter) => {
    const row = starting.rows.get(cacheKey(identity, adapter));
    return !row || +row.refreshAt <= Date.now();
  });
  // Serialize products from the same provider to honor its request spacing.
  const groups = new Map<string, PricingAdapter[]>();
  for (const adapter of due) {
    const group = groups.get(adapter.id) ?? [];
    group.push(adapter);
    groups.set(adapter.id, group);
  }
  const outcomes = await Promise.allSettled([...groups.values()].map(async (group) => {
    for (const [index, adapter] of group.entries()) {
      if (index > 0) {
        if (Date.now() + adapter.spacingMs + 300 >= deadline) break;
        await wait(adapter.spacingMs);
      }
      await refreshAdapter(identity, adapter, deadline, db);
    }
  }));
  if (outcomes.some((result) => result.status === "rejected")) console.warn("[pricing] cache refresh interrupted");
  const { cached } = due.length ? await readPriceCache([target], db) : starting;
  const market = mergeTarget(target, cached);
  const now = Date.now();
  const sources = enabledSalesSources();
  const [history, storedSales] = await Promise.all([
    getPricingHistory(target, 92, db),
    sources.length ? db.pricingSale.findMany({
      where: { identity: identity.key, source: { in: sources }, soldAt: { gte: new Date(now - days * DAY), lte: new Date(now) } },
      orderBy: [{ soldAt: "desc" }, { saleId: "asc" }],
      select: { source: true, saleId: true, variant: true, language: true, condition: true, grader: true, grade: true, currency: true, amount: true, soldAt: true },
    }) : [],
  ]);

  const options = new Map(market.variants.map((variant) => [variant.id, variant]));
  const languages = new Map<string, Set<string>>();
  for (const sale of storedSales) {
    const group = languages.get(sale.variant) ?? new Set();
    group.add(sale.language);
    languages.set(sale.variant, group);
  }
  const sales = [...(market.sales ?? [])];
  for (const row of storedSales) {
    if (languages.get(row.variant)?.size !== 1 ||
      (options.has(row.variant) && options.get(row.variant)?.language !== row.language)) continue;
    if (!/^[A-Z]{3}$/.test(row.currency)) continue;
    if (row.grader ? (!isGrader(row.grader) || !gradeFor(row.grader, row.grade) || row.condition !== null)
      : (row.grade !== null || (row.condition !== null && !isCondition(row.condition)))) continue;
    options.set(row.variant, { id: row.variant, language: row.language, label: variantLabel(row.variant) });
    sales.push({
      source: row.source, saleId: row.saleId, variant: row.variant, currency: row.currency, amount: row.amount.toNumber(),
      soldAt: row.soldAt.toISOString(), condition: isCondition(row.condition) ? row.condition : null,
      grader: isGrader(row.grader) ? row.grader : null, grade: row.grade,
    });
  }
  const bySale = new Map<string, Sale>();
  const conflicts = new Set<string>();
  for (const sale of sales) {
    const id = JSON.stringify([sale.source, sale.saleId]);
    const old = bySale.get(id);
    if (old && (old.variant !== sale.variant || old.grader !== sale.grader || old.grade !== sale.grade ||
      old.condition !== sale.condition || old.soldAt !== sale.soldAt || old.currency !== sale.currency || old.amount !== sale.amount)) conflicts.add(id);
    bySale.set(id, sale);
  }
  const qualifying = [...bySale.entries()].filter(([id, sale]) => !conflicts.has(id) && Date.parse(sale.soldAt) >= now - days * DAY)
    .map(([, sale]) => sale).sort((a, b) => b.soldAt.localeCompare(a.soldAt));
  return {
    identity, variants: [...options.values()],
    quotes: market.quotes.map((point) => ({ ...point, changes: snapshotChanges(point, history) })),
    sales: summarizeSales(qualifying, days, now), recentSales: qualifying.slice(0, 60),
    priorGrades: history.flatMap(series => {
      const last = series.points.at(-1);
      if (!last || series.source !== "PokeInvest" || !series.grader || !series.grade ||
          market.quotes.some(q => q.variant === series.variant && q.currency === series.currency &&
            q.grader === series.grader && q.grade === series.grade && q.market !== null && !q.stale)) return [];
      return [{variant:series.variant,currency:series.currency,grader:series.grader,grade:series.grade,...last}];
    }),
    unavailable: adapters.some(adapter => {
      const response = cached.get(cacheKey(identity, adapter));
      return !response || response.partial;
    }),
  };
}

export async function resolvePriceIdentity(id: string, game: string | null, db = prisma) {
  const card = await db.card.findUnique({ where: { id }, select: { game: true, externalId: true } });
  if (card) return priceIdentity(card.game, card.externalId);
  return game ? priceIdentity(game, id) : null;
}
