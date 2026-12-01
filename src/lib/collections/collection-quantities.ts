import { prisma } from "@/lib/prisma";
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";

const MAX_BULK_CARDS = 250;

export function countBulkCardIds(input: unknown): Map<string, number> | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_BULK_CARDS) return null;
  const counts = new Map<string, number>();
  for (const id of input) {
    if (typeof id !== "string" || !id || id.length > 128 || id.trim() !== id) return null;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export function incrementCollectionCard(
  collectionId: string, cardId: string, quantity = 1,
  db: Pick<PrismaClient, "collectionCard"> = prisma,
) {
  return db.collectionCard.upsert({
    where: { collectionId_cardId: { collectionId, cardId } },
    create: { collectionId, cardId, quantity },
    update: { quantity: { increment: quantity } },
  });
}

export function collectionWriteKey(header: string | null): string | null {
  return header && /^[A-Za-z0-9_-]{16,96}$/.test(header) ? header : null;
}

export function collectionRequestHash(kind: "single" | "bulk", counts: ReadonlyMap<string, number>) {
  const payload = JSON.stringify([kind, [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))]);
  return createHash("sha256").update(payload).digest("hex");
}

async function lockCollector(userId: string, tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
  return rows.length > 0;
}

function findPrimaryCollection(userId: string, db: Pick<PrismaClient, "collection">) {
  // Preserve all pre-existing collections and consistently use the earliest.
  return db.collection.findFirst({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

async function getPrimaryUnderLock(userId: string, tx: Prisma.TransactionClient) {
  return await findPrimaryCollection(userId, tx) ??
    await tx.collection.create({ data: { userId, name: "My Core Collection" } });
}

async function incrementBatch(collectionId: string, counts: ReadonlyMap<string, number>, tx: Prisma.TransactionClient) {
  // Zero-quantity rows are visible only inside this transaction. Grouping by
  // quantity keeps a normal pile of unique cards to a single bulk update.
  const cardIds = [...counts.keys()];
  await tx.collectionCard.createMany({ data: cardIds.map((cardId) => ({ collectionId, cardId, quantity: 0 })), skipDuplicates: true });
  const byQuantity = new Map<number, string[]>();
  for (const [cardId, quantity] of counts) {
    const ids = byQuantity.get(quantity) ?? [];
    ids.push(cardId);
    byQuantity.set(quantity, ids);
  }
  for (const [increment, ids] of byQuantity) {
    await tx.collectionCard.updateMany({ where: { collectionId, cardId: { in: ids } }, data: { quantity: { increment } } });
  }
  const rows = await tx.collectionCard.findMany({ where: { collectionId, cardId: { in: cardIds } } });
  const byId = new Map(rows.map((row) => [row.cardId, row]));
  return cardIds.map((cardId) => byId.get(cardId)!);
}

export async function getOrCreatePrimaryCollection(userId: string, db = prisma) {
  const existing = await findPrimaryCollection(userId, db);
  if (existing) return existing;
  return db.$transaction(async (tx) => await lockCollector(userId, tx) ? getPrimaryUnderLock(userId, tx) : null);
}

export async function writeCollectionCards(
  userId: string,
  kind: "single" | "bulk",
  counts: ReadonlyMap<string, number>,
  key: string | null,
  db = prisma,
) {
  const requestHash = collectionRequestHash(kind, counts);
  return db.$transaction(async (tx) => {
    if (!await lockCollector(userId, tx)) return { status: "missing" } as const;

    if (key) {
      const existing = await tx.collectionWrite.findUnique({ where: { userId_key: { userId, key } } });
      if (existing) {
        return existing.requestHash === requestHash
          ? { status: "saved" as const, response: existing.response, replay: true }
          : { status: "conflict" as const };
      }
    }

    const collection = await getPrimaryUnderLock(userId, tx);
    const [cardId, copies] = counts.entries().next().value!;
    const entries = kind === "single"
      ? [await incrementCollectionCard(collection.id, cardId, copies, tx)]
      : await incrementBatch(collection.id, counts, tx);
    const added = [...counts.values()].reduce((total, quantity) => total + quantity, 0);
    const total = await tx.collectionCard.aggregate({ where: { collectionId: collection.id }, _sum: { quantity: true } });
    const totalCards = total._sum.quantity ?? 0;
    const quantity = entries[0].quantity;
    const response = JSON.parse(JSON.stringify({
      success: true,
      data: kind === "single" ? entries[0] : entries,
      archive: kind === "single" ? { totalCards, quantity } : { totalCards, added },
      message: kind === "bulk" ? `Successfully added ${added} cards` :
        quantity === 1 ? "Card added to collection" : "Card quantity updated",
    })) as Prisma.InputJsonObject;
    if (key) await tx.collectionWrite.create({ data: { userId, key, requestHash, response } });
    return { status: "saved", response, replay: false } as const;
  }, { timeout: 15_000 });
}
