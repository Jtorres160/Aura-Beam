import assert from "node:assert/strict";
import test from "node:test";
import { collectionRequestHash, collectionWriteKey, countBulkCardIds, incrementCollectionCard } from "@/lib/collections/collection-quantities";
import type { PrismaClient } from "@prisma/client";

test("counts repeat cards and rejects malformed or excessive batches", () => {
  assert.deepEqual([...countBulkCardIds(["card-b", "card-a", "card-b"])!], [["card-b", 2], ["card-a", 1]]);
  for (const invalid of [null, [], [{}], [" "], [" card"], Array(251).fill("card")]) {
    assert.equal(countBulkCardIds(invalid), null);
  }
});

test("single adds use database increments", async (t) => {
  const upsert = t.mock.fn((input: unknown) => input);
  const db = { collectionCard: { upsert } } as unknown as PrismaClient;
  await incrementCollectionCard("collection", "single", 1, db);
  const operations = upsert.mock.calls.map((call) => call.arguments[0]);
  assert.deepEqual(operations[0], {
    where: { collectionId_cardId: { collectionId: "collection", cardId: "single" } },
    create: { collectionId: "collection", cardId: "single", quantity: 1 },
    update: { quantity: { increment: 1 } },
  });
});

test("idempotency hashes are order-independent and bind card IDs, quantities and operation type", () => {
  const entries = new Map([["b", 2], ["a", 1]]);
  const hash = collectionRequestHash("bulk", entries);
  assert.equal(hash, collectionRequestHash("bulk", new Map([["a", 1], ["b", 2]])));
  assert.notEqual(hash, collectionRequestHash("bulk", new Map([["a", 2], ["b", 2]])));
  assert.notEqual(hash, collectionRequestHash("single", entries));
  assert.equal(collectionWriteKey("550e8400-e29b-41d4-a716-446655440000"), "550e8400-e29b-41d4-a716-446655440000");
  assert.equal(collectionWriteKey("bad key"), null);
});
