import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getOrCreatePrimaryCollection } from "@/lib/collections/collection-quantities";

const card = {
  select: {
    id: true,
    name: true,
    game: true,
    setName: true,
    collectorNumber: true,
    thumbnailUrl: true,
    imageUrl: true,
  },
};

// Keep the home payload bounded even when the collection has thousands of entries.
export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) return new Response(null, { status: 401 });
  const primary = await getOrCreatePrimaryCollection(userId);
  if (!primary) return new Response(null, { status: 401 });
  const where = { collectionId: primary.id };
  const [collection, recent, decks, watchCount, watching] = await Promise.all([
    prisma.collectionCard.aggregate({ where, _sum: { quantity: true } }),
    prisma.collectionCard.findMany({
      where,
      select: { card, quantity: true },
      orderBy: [{ addedAt: "desc" }, { id: "desc" }],
      take: 3,
    }),
    prisma.deck.count({ where: { userId, game: "MTG" } }),
    prisma.watchlist.count({ where: { userId } }),
    prisma.watchlist.findMany({
      where: { userId },
      select: { card },
      orderBy: { createdAt: "desc" },
      take: 3,
    }),
  ]);
  return Response.json(
    {
      copies: collection._sum.quantity ?? 0,
      recent,
      decks,
      watchCount,
      watching,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
