// Isolated in-memory PostgreSQL smoke through PGlite. This script never reads
// DATABASE_URL. Install PGlite and PGlite Socket in a temporary tool directory.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import { getOrCreatePrimaryCollection, writeCollectionCards } from "@/lib/collections/collection-quantities";
import { reserveScanAttempt } from "@/lib/scanner/scan-budget";

const toolDirectory = process.argv[2];
if (!toolDirectory) throw new Error("Pass the temporary directory containing PGlite's node_modules.");
const requireTool = createRequire(resolve(toolDirectory, "package.json"));
const { PGlite } = await import(pathToFileURL(requireTool.resolve("@electric-sql/pglite")));
const { PGLiteSocketServer } = await import(pathToFileURL(requireTool.resolve("@electric-sql/pglite-socket")));
const db = new PGlite();
const port = 38423;
const socket = new PGLiteSocketServer({ db, host: "127.0.0.1", port });
let prisma;
try {
  await db.exec(`
    CREATE TABLE "users" (
      id text PRIMARY KEY, "scansToday" integer NOT NULL DEFAULT 0, "scansResetAt" timestamp NOT NULL DEFAULT now()
    );
    CREATE TABLE "collections" (
      id text PRIMARY KEY, "userId" text NOT NULL REFERENCES "users"(id), name text NOT NULL,
      "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL
    );
    CREATE TABLE "cards" (id text PRIMARY KEY);
    CREATE TABLE "portfolio_snapshots" (id text PRIMARY KEY);
    CREATE TABLE "collection_cards" (
      id text PRIMARY KEY, "collectionId" text NOT NULL REFERENCES "collections"(id),
      "cardId" text NOT NULL REFERENCES "cards"(id), quantity integer NOT NULL,
      condition text, notes text, "addedAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL,
      UNIQUE ("collectionId", "cardId")
    );
    INSERT INTO "users" VALUES ('owner', 99, '2026-11-19'), ('other', 0, '2026-11-19'), ('new-owner', 0, '2026-11-19');
    INSERT INTO "cards" VALUES ('a-card'), ('b-card');
  `);
  await db.exec(await readFile(new URL("../docs/scanner-v2/collection-writes.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../docs/pricing/pricing-schema.sql", import.meta.url), "utf8"));
  await socket.start();
  prisma = new PrismaClient({
    datasources: { db: { url: `postgresql://postgres:fixture-only@127.0.0.1:${port}/postgres?sslmode=disable&connection_limit=1` } },
  });
  const mutation = "fixture-same-key-000";
  const expected = new Map([["b-card", 1], ["a-card", 2]]);
  const primary = await getOrCreatePrimaryCollection("owner", prisma);
  const first = await writeCollectionCards("owner", "bulk", expected, mutation, prisma);
  const replay = await writeCollectionCards("owner", "bulk", new Map([...expected].reverse()), mutation, prisma);
  assert.equal(first.status, "saved");
  assert.equal(replay.status, "saved");
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.response, first.response);
  assert.equal((await writeCollectionCards("owner", "bulk", new Map([["a-card", 10]]), mutation, prisma)).status, "conflict");
  assert.equal((await writeCollectionCards("other", "single", new Map([["a-card", 1]]), mutation, prisma)).status, "saved");
  assert.equal((await writeCollectionCards("deleted", "single", new Map([["a-card", 1]]), mutation, prisma)).status, "missing");
  await assert.rejects(
    writeCollectionCards("owner", "bulk", new Map([["a-card", 9], ["z-missing", 1]]), "fixture-rollback-000", prisma),
    { code: "P2003" },
  );
  await assert.rejects(
    writeCollectionCards("new-owner", "bulk", new Map([["z-missing", 1]]), "fixture-rollback-001", prisma),
    { code: "P2003" },
  );
  assert.equal(await prisma.collection.count({ where: { userId: "new-owner" } }), 0);
  const ownerCards = await prisma.collectionCard.findMany({ where: { collectionId: primary.id }, orderBy: { cardId: "asc" } });
  assert.deepEqual(ownerCards.map(({ cardId, quantity }) => [cardId, quantity]), [["a-card", 2], ["b-card", 1]]);
  const now = new Date("2026-11-19T16:00:00Z");
  assert.equal(await reserveScanAttempt("owner", now, prisma), "reserved");
  assert.equal(await reserveScanAttempt("owner", now, prisma), "limited");
  assert.equal(await reserveScanAttempt("deleted", now, prisma), "missing");
  assert.equal(await reserveScanAttempt("owner", new Date("2026-11-20T00:00:00Z"), prisma), "reserved");
  console.log("Database smoke passed for exact-once retry, cross-account isolation, atomic rollback, paid-attempt limit, and midnight reset.");
} finally {
  await prisma?.$disconnect();
  await socket.stop();
  await db.close();
}
