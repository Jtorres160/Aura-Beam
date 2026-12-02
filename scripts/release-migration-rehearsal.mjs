// Disposable PGlite rehearsal. Never connects to DATABASE_URL or staging.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const receiptSql = await readFile(new URL("../docs/scanner-v2/collection-writes.sql", import.meta.url), "utf8");
const pricingSql = await readFile(new URL("../docs/pricing/pricing-schema.sql", import.meta.url), "utf8");
const original = new PGlite();
let restored;
let verifiedRestore;
try {
  await original.exec(`
    CREATE TABLE users (id text PRIMARY KEY);
    CREATE TABLE cards (id text PRIMARY KEY);
    CREATE TABLE collections (id text PRIMARY KEY, "userId" text NOT NULL REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE collection_cards (
      id text PRIMARY KEY, "collectionId" text NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
      "cardId" text NOT NULL REFERENCES cards(id) ON DELETE CASCADE, quantity integer NOT NULL
    );
    CREATE TABLE portfolio_snapshots (id text PRIMARY KEY);
    INSERT INTO users VALUES ('rehearsal-owner');
    INSERT INTO cards VALUES ('rehearsal-card');
    INSERT INTO collections VALUES ('rehearsal-collection', 'rehearsal-owner');
    INSERT INTO collection_cards VALUES ('rehearsal-holding', 'rehearsal-collection', 'rehearsal-card', 3);
    INSERT INTO portfolio_snapshots VALUES ('rehearsal-snapshot');
  `);

  const beforeMigration = await original.dumpDataDir();
  restored = new PGlite({ loadDataDir: beforeMigration });
  assert.equal((await restored.query("SELECT quantity FROM collection_cards WHERE id = 'rehearsal-holding'"))
    .rows[0].quantity, 3, "pre-migration snapshot must restore existing holdings");
  await restored.exec(receiptSql);
  await restored.exec(pricingSql);

  const holding = (await restored.query('SELECT quantity, "pricingRevision" FROM collection_cards WHERE id = $1',
    ["rehearsal-holding"])).rows[0];
  assert.deepEqual(holding, { quantity: 3, pricingRevision: 0 });
  assert.equal((await restored.query('SELECT "pricingBasis" FROM portfolio_snapshots WHERE id = $1',
    ["rehearsal-snapshot"])).rows[0].pricingBasis, "legacy");
  await restored.query('INSERT INTO collection_writes ("userId", key, "requestHash", response) VALUES ($1,$2,$3,$4)',
    ["rehearsal-owner", "same-key", "hash", JSON.stringify({ saved: true })]);
  await assert.rejects(restored.query('INSERT INTO collection_writes ("userId", key, "requestHash", response) VALUES ($1,$2,$3,$4)',
    ["rehearsal-owner", "same-key", "other-hash", "{}"]), /unique|duplicate/i);
  await assert.rejects(restored.query('INSERT INTO collection_pricing_lots (id, "collectionCardId", quantity, variant) VALUES ($1,$2,$3,$4)',
    ["bad-lot", "rehearsal-holding", 0, "nonfoil"]), /check constraint/i);
  const tables = ["collection_writes", "collection_pricing_lots", "pricing_products", "pricing_cache",
    "pricing_observations", "pricing_provider_budgets", "pricing_sales"];
  for (const name of tables) {
    assert.equal((await restored.query("SELECT to_regclass($1) AS name", [name])).rows[0].name, name);
  }
  const migratedSnapshot = await restored.dumpDataDir();
  verifiedRestore = new PGlite({ loadDataDir: migratedSnapshot });
  assert.equal((await verifiedRestore.query('SELECT quantity FROM collection_cards WHERE id = $1',
    ["rehearsal-holding"])).rows[0].quantity, 3);
  assert.equal((await verifiedRestore.query('SELECT count(*)::integer AS count FROM collection_writes WHERE key = $1',
    ["same-key"])).rows[0].count, 1);
  assert.equal((await verifiedRestore.query('SELECT relrowsecurity FROM pg_class WHERE oid = $1::regclass',
    ["pricing_sales"])).rows[0].relrowsecurity, true);
  await verifiedRestore.query("DELETE FROM users WHERE id = 'rehearsal-owner'");
  assert.equal((await verifiedRestore.query("SELECT count(*)::integer AS count FROM collection_writes")).rows[0].count, 0);
  console.log("Disposable migration backup, restore, additive SQL, constraints, row retention, and receipt cascade passed.");
} finally {
  await verifiedRestore?.close();
  await restored?.close();
  await original.close();
}
