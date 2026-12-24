import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { validLines } from "@/lib/magic/cards";

const invalid = () =>
  Response.json(
    { error: "Check the name and card list. Decks can hold 1,000 cards and 500 printings." },
    { status: 400 },
  );
const conflict = () =>
  Response.json({ error: "This list changed. Reload it before saving again." }, { status: 409 });

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) return new Response(null, { status: 401 });
  const [decks, binders] = await Promise.all([
    prisma.deck.findMany({ where: { userId, game: "MTG" }, orderBy: { updatedAt: "desc" } }),
    prisma.folder.findMany({ where: { userId, parentId: null }, orderBy: { updatedAt: "desc" } }),
  ]);
  return Response.json({ decks, binders }, { headers: { "Cache-Control": "private, no-store" } });
}
export async function POST(request: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) return new Response(null, { status: 401 });
  if (!request.headers.get("content-type")?.startsWith("application/json")) return invalid();
  const body = await request.json().catch(() => null);
  if (!body || !["deck", "binder"].includes(body.kind)) return invalid();
  const { id, kind, updatedAt, cards, entryIds, format } = body;
  if (
    typeof id !== "string" ||
    (id && (typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt))))
  )
    return invalid();
  const where = { id, userId, updatedAt: id ? new Date(updatedAt) : undefined };
  if (body.remove === true && id) {
    const result =
      kind === "deck"
        ? await prisma.deck.deleteMany({ where: { ...where, game: "MTG" } })
        : await prisma.folder.deleteMany({ where: { ...where, parentId: null } });
    return result.count ? Response.json({ removed: true }) : conflict();
  }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 80) return invalid();
  if (kind === "deck") {
    if (!validLines(cards) || typeof format !== "string" || format.length > 32) return invalid();
    const data = { name, cards, format, game: "MTG" };
    if (!id) return Response.json(await prisma.deck.create({ data: { ...data, userId } }));
    const [result, deck] = await prisma.$transaction([
      prisma.deck.updateMany({ where: { ...where, game: "MTG" }, data }),
      prisma.deck.findFirst({ where: { userId, id, game: "MTG" } }),
    ]);
    return result.count ? Response.json(deck) : conflict();
  }
  if (!Array.isArray(entryIds) || entryIds.length > 10000 || entryIds.some((v) => typeof v !== "string"))
    return invalid();
  if (
    entryIds.length &&
    (await prisma.collectionCard.count({ where: { id: { in: entryIds }, collection: { userId } } })) !==
      entryIds.length
  )
    return invalid();
  const data = { name, entryIds };
  if (!id) return Response.json(await prisma.folder.create({ data: { ...data, userId } }));
  const [result, binder] = await prisma.$transaction([
    prisma.folder.updateMany({ where: { ...where, parentId: null }, data }),
    prisma.folder.findFirst({ where: { userId, id, parentId: null } }),
  ]);
  return result.count ? Response.json(binder) : conflict();
}
