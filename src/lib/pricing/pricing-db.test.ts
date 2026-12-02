import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaClient } from "@prisma/client";
import { refreshCollectionPricing, saveHoldingLots } from "@/lib/pricing/collection";
import { DAY, priceIdentity, type HoldingLot, type MarketQuote } from "@/lib/pricing/model";
import { cacheKey, PriceSourceError, type PricingAdapter } from "@/lib/pricing/providers";
import { getPricingHistory, readPriceCache, refreshAdapter } from "@/lib/pricing/store";

test("pricing SQL and real Prisma transactions enforce leases, budgets, ownership and atomic holdings", { timeout: 25_000 }, async () => {
  const postgres = new PGlite();
  const socket = new PGLiteSocketServer({ db: postgres, host: "127.0.0.1", port: 0 });
  let db: PrismaClient | undefined;
  try {
    await postgres.exec(`
      CREATE TABLE "users" (id text PRIMARY KEY);
      CREATE TABLE "cards" (id text PRIMARY KEY, "game" text NOT NULL, "externalId" text);
      CREATE TABLE "portfolio_snapshots" (id text PRIMARY KEY);
      CREATE TABLE "collections" (id text PRIMARY KEY, "userId" text REFERENCES "users"(id));
      CREATE TABLE "collection_cards" (
        id text PRIMARY KEY, "collectionId" text REFERENCES "collections"(id), "cardId" text REFERENCES "cards"(id),
        quantity int NOT NULL, condition text, "updatedAt" timestamp NOT NULL DEFAULT now()
      );
      INSERT INTO "users" VALUES ('owner'), ('other');
      INSERT INTO "cards" VALUES ('native-card', 'MTG', 'e768c957-3a1f-42f5-853a-96942f645df5');
      INSERT INTO "collections" VALUES ('owner-collection', 'owner');
      INSERT INTO "collection_cards" VALUES ('owner-holding', 'owner-collection', 'native-card', 3, 'LP', now());
    `);
    await postgres.exec(await readFile(new URL("../../../docs/pricing/pricing-schema.sql", import.meta.url), "utf8"));
    await socket.start();
    db = new PrismaClient({ datasources: { db: { url: `postgresql://postgres:test-only@${socket.getServerConn()}/postgres?sslmode=disable&connection_limit=1` } } });
    const lot: HoldingLot = { quantity: 1, variant: "foil", grader: "PSA", grade: "9", certification: "12345", condition: null };
    assert.equal(await saveHoldingLots("other", "owner-holding", 0, 3, [lot], db), "missing");
    assert.equal(await saveHoldingLots("owner", "owner-holding", 0, 3, [{ ...lot, quantity: 4 }], db), "invalid");
    assert.equal(await saveHoldingLots("owner", "owner-holding", 0, 3, [lot], db), "saved");
    assert.equal(await saveHoldingLots("owner", "owner-holding", 0, 3, [], db), "conflict");
    await assert.rejects(saveHoldingLots("owner", "owner-holding", 1, 3, [{ ...lot, variant: "invalid variant" }], db));
    assert.equal(await db.collectionPricingLot.count({ where: { collectionCardId: "owner-holding", grade: "9" } }), 1);
    assert.equal((await db.collectionCard.findUnique({
      where: { id: "owner-holding" }, select: { quantity: true, pricingRevision: true, condition: true },
    }))?.pricingRevision, 1);
    await db.collectionCard.update({ where: { id: "owner-holding" }, data: { quantity: { increment: 1 } }, select: { id: true } });
    assert.equal(await saveHoldingLots("owner", "owner-holding", 1, 3, [lot], db), "conflict");
    assert.equal(await db.collectionPricingLot.count(), 1);
    assert.deepEqual(await refreshCollectionPricing(Date.now() + 1_000, "other", db), { status: "complete", checked: 0, updated: 0 });

    const identity = priceIdentity("MTG", "e768c957-3a1f-42f5-853a-96942f645df5")!;
    const price: MarketQuote = { variant: "foil", currency: "USD", grader: null, grade: null, condition: null,
      source: "Fixture source", match: "Fixture printing", observedAt: new Date().toISOString(), sourceUpdatedAt: null, market: 2.50, listingLow: null };
    let requests = 0;
    const adapter: PricingAdapter = {
      id: "integration", revision: "v1", spacingMs: 0, refreshMs: DAY, maxAgeMs: 7 * DAY, dailyLimit: 4,
      creditsPerRequest: 2, keepHistory: true,
      lookup: async () => {
        requests++;
        return { variants: [{ id: "foil", label: "Foil", language: "en" }], quotes: [price] };
      },
    };
    const target = { identity, adapters: [adapter] };
    const key = cacheKey(identity, adapter);
    const deadline = () => Date.now() + 2_000;
    assert.deepEqual(await Promise.all([
      refreshAdapter(identity, adapter, deadline(), db),
      refreshAdapter(identity, adapter, deadline(), db),
    ]), [true, true]);
    assert.equal(requests, 1);
    assert.equal(await refreshAdapter(identity, adapter, deadline(), db), false);
    assert.equal((await getPricingHistory(target, 30, db))[0].points.length, 1);

    await db.pricingCache.update({ where: { key }, data: { checkedAt: new Date(Date.now() - 2 * DAY), refreshAt: new Date(0) } });
    const failed = { ...adapter, lookup: async () => { throw new PriceSourceError("rate_limited", 60_000); } };
    assert.equal(await refreshAdapter(identity, failed, deadline(), db), false);
    const cached = (await readPriceCache([target], db)).cached.get(key);
    assert.equal(cached?.quotes[0].market, 2.50);
    assert.equal(cached?.quotes[0].stale, true);
    const budget = await db.pricingProviderBudget.findUnique({ where: { provider: adapter.id } });
    assert.equal(budget?.attempts, 2);
    assert.equal(budget?.usedUnits, 4);
    assert((budget?.nextAttemptAt.getTime() ?? 0) > Date.now());
    assert.equal(await refreshAdapter(identity, { ...adapter, revision: "v2" }, deadline(), db), false);
    assert.equal(requests, 1);
    const revised = { identity, adapters: [{ ...adapter, revision: "v2" }] };
    assert.equal((await readPriceCache([revised], db)).cached.size, 0);
    assert.equal((await getPricingHistory(revised, null, db)).length, 0);

    // Daily writes replace the observation for that source/printing/day.
    await db.pricingProviderBudget.delete({ where: { provider: adapter.id } });
    await db.pricingCache.update({ where: { key }, data: { refreshAt: new Date(0) } });
    assert.equal(await refreshAdapter(identity, adapter, deadline(), db), true);
    assert.equal(await db.pricingObservation.count(), 1);
  } finally {
    await db?.$disconnect();
    if (db) await socket.stop();
    await postgres.close();
  }
});
