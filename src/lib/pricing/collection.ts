import { prisma } from "@/lib/prisma";
import { parseHoldingLots, priceIdentity, type HoldingLot, type PricingIdentity } from "@/lib/pricing/model";
import { includeSales, loadPriceTargets, mergeTarget, readPriceCache, refreshAdapter } from "@/lib/pricing/store";
import { cacheKey } from "@/lib/pricing/providers";
import { valueHoldings, type HoldingInput } from "@/lib/pricing/valuation";

type Database = typeof prisma;
type HoldingRow = Omit<HoldingInput, "card" | "pricingLots"> & {
  pricingLots: { verifiedAt: Date | null }[];
  card: { externalId: string | null; name: string; game: string };
};

export async function getCollectionValuation(holdings: HoldingRow[], db = prisma) {
  const byCard = new Map<string, PricingIdentity>();
  for (const { cardId, card } of holdings) {
    const identity = priceIdentity(card.game, card.externalId);
    if (identity) byCard.set(cardId, identity);
  }
  const unique = new Map([...byCard.values()].map((identity) => [identity.key, identity]));
  const targets = await loadPriceTargets([...unique.values()], db);
  const { cached } = await readPriceCache(targets, db);
  const recorded = new Map<string, Set<string>>();
  for (const row of holdings) {
    const key = byCard.get(row.cardId)?.key;
    if (!key) continue;
    const variants = recorded.get(key) ?? new Set<string>();
    for (const lot of parseHoldingLots(row.pricingLots) ?? []) variants.add(lot.variant);
    recorded.set(key, variants);
  }
  for (const target of targets) includeSales(target,cached,[...(recorded.get(target.identity.key) ?? [])]);
  const extra = targets.map(target => ({identity:target.identity,adapters:target.adapters.filter(a=>a.id==="pokeinvest")}));
  if (extra.some(target=>target.adapters.length)) {
    for (const [key,result] of (await readPriceCache(extra,db,Date.now(),true)).cached) cached.set(key,result);
  }
  const markets = new Map(targets.map((target) => [target.identity.key, { identity: target.identity, data: mergeTarget(target, cached) }]));
  return valueHoldings(
    holdings.map((row) => ({
      ...row, pricingLots: (parseHoldingLots(row.pricingLots) ?? []).map((lot, index) => ({
        ...lot, verifiedAt: row.pricingLots[index].verifiedAt?.toISOString(),
      })),
    })),
    new Map([...byCard.entries()].flatMap(([cardId, identity]) => {
      const market = markets.get(identity.key);
      return market ? [[cardId, market] as const] : [];
    })),
  );
}

export async function saveHoldingLots(
  userId: string, id: string, revision: number, quantity: number, lots: HoldingLot[], db: Database = prisma,
) {
  if (lots.reduce((sum, lot) => sum + lot.quantity, 0) > quantity) return "invalid";
  return db.$transaction(async (tx) => {
    // The conditional UPDATE takes the row lock shared by add/bulk increments.
    const write = await tx.collectionCard.updateMany({
      where: { id, quantity, pricingRevision: revision, collection: { userId } },
      data: { pricingRevision: { increment: 1 } },
    });
    if (!write.count) {
      const row = await tx.collectionCard.findFirst({ where: { id, collection: { userId } }, select: { id: true } });
      return row ? "conflict" : "missing";
    }
    const verifications = await tx.collectionPricingLot.findMany({
      where: { collectionCardId: id, verifiedAt: { not: null } },
    });
    await tx.collectionPricingLot.deleteMany({ where: { collectionCardId: id } });
    if (lots.length) await tx.collectionPricingLot.createMany({ data: lots.map((lot) => {
      const prior = lot.certification ? verifications.find((item) => item.variant === lot.variant &&
        item.grader === lot.grader && item.grade === lot.grade &&
        item.certification?.toUpperCase() === lot.certification?.toUpperCase()) : undefined;
      return { ...lot, collectionCardId: id, verifiedAt: prior?.verifiedAt, verificationEvidence: prior?.verificationEvidence };
    }) });
    return "saved";
  });
}

export async function refreshCollectionPricing(deadline: number, userId?: string, db = prisma) {
  // A bounded queue rotates by last attempted refresh. A failed or unavailable
  // source moves behind untouched holdings and remains retryable next run.
  const records = await db.$queryRaw<{ game: string; externalId: string }[]>`
    WITH owned AS (
      SELECT DISTINCT c."game", c."externalId",
        (CASE WHEN c."game" IN ('YUGI', 'YGO') THEN 'YUGIOH' ELSE c."game" END)
        || ':' || c."externalId" AS identity
      FROM "cards" c
      JOIN "collection_cards" cc ON cc."cardId" = c."id"
      JOIN "collections" co ON co."id" = cc."collectionId"
      WHERE c."externalId" IS NOT NULL
        AND (${userId ?? null}::text IS NULL OR co."userId" = ${userId ?? null}::text)
    )
    SELECT owned."game", owned."externalId"
    FROM owned
    LEFT JOIN LATERAL (
      SELECT MAX("refreshAt") AS due
      FROM "pricing_cache" pc
      WHERE pc."identity" = owned.identity
        AND (pc."key" LIKE '%:scryfall:1'
          OR (${process.env.PRICING_TCGDEX_ENABLED !== "0"} AND pc."key" LIKE '%:tcgdex:1')
          OR (${process.env.PRICING_POKEMON_LEGACY !== "0"} AND pc."key" LIKE '%:pokemon-tcg:1')
          OR (${process.env.PRICING_SCRYDEX_ENABLED === "1" && Boolean(process.env.SCRYDEX_API_KEY && process.env.SCRYDEX_TEAM_ID)}
            AND pc."key" LIKE '%:scrydex:1')
          OR (${process.env.PRICING_PRICECHARTING_ENABLED === "1" && Boolean(process.env.PRICECHARTING_API_TOKEN)}
            AND pc."key" LIKE '%:pricecharting:%')
          OR (${process.env.PRICING_TCG_API_ENABLED === "1" && Boolean(process.env.TCG_API_KEY)}
            AND pc."key" LIKE '%:tcg-api:%'))
    ) schedule ON TRUE
    WHERE (owned."game" = 'MTG'
      OR (owned."game" = 'POKEMON' AND ${process.env.PRICING_TCGDEX_ENABLED !== "0" || process.env.PRICING_POKEMON_LEGACY !== "0" ||
        (process.env.PRICING_SCRYDEX_ENABLED === "1" && Boolean(process.env.SCRYDEX_API_KEY && process.env.SCRYDEX_TEAM_ID))})
      OR (${process.env.PRICING_PRICECHARTING_ENABLED === "1" && Boolean(process.env.PRICECHARTING_API_TOKEN)}
        AND EXISTS (SELECT 1 FROM "pricing_products" p WHERE p."identity" = owned.identity AND p."provider" = 'pricecharting'))
      OR (${process.env.PRICING_TCG_API_ENABLED === "1" && Boolean(process.env.TCG_API_KEY)}
        AND EXISTS (SELECT 1 FROM "pricing_products" p WHERE p."identity" = owned.identity AND p."provider" = 'tcg-api')))
      AND (schedule.due IS NULL OR schedule.due <= CURRENT_TIMESTAMP)
    ORDER BY schedule.due NULLS FIRST, owned.identity
    LIMIT 20
  `;
  const ids = records.flatMap((row) => {
    const identity = priceIdentity(row.game, row.externalId);
    return identity ? [identity] : [];
  });
  const targets = await loadPriceTargets(ids, db);
  const { rows } = await readPriceCache(targets, db);
  let checked = 0;
  let updated = 0;
  const next = new Map<string, number>();
  for (const { identity, adapters } of targets) {
    for (const adapter of adapters) {
      if (Date.now() + 300 >= deadline) return { status: "incomplete_budget", checked, updated };
      const row = rows.get(cacheKey(identity, adapter));
      if (row && +row.refreshAt > Date.now()) continue;
      const delay = Math.max(0, (next.get(adapter.id) ?? 0) - Date.now());
      if (Date.now() + delay + 300 >= deadline) return { status: "incomplete_budget", checked, updated };
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      const started = Date.now();
      checked++;
      if (await refreshAdapter(identity, adapter, deadline, db)) updated++;
      next.set(adapter.id, started + adapter.spacingMs);
    }
  }
  return { status: "complete", checked, updated };
}
