import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { fetchPrintingById, fetchPrintingByIdAcrossGames } from "@/lib/scanner/candidates";
import { persistPrinting } from "@/lib/cards/persist-printing";
import { normalizeGame } from "@/lib/search/identity";

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const body = await req.json().catch(() => null);
    const cardId = body?.cardId;
    const game = typeof body?.game === "string" ? normalizeGame(body.game) : null;
    if (
      typeof cardId !== "string" ||
      !cardId ||
      cardId.length > 128 ||
      cardId !== cardId.trim() ||
      (body.game != null && !game)
    ) {
      return NextResponse.json({ success: false, message: "Invalid card or game" }, { status: 400 });
    }

    let card = await prisma.card.findFirst({
      where: { ...(game && { game }), OR: [{ id: cardId }, { externalId: cardId }] },
    });
    if (!card) {
      const lookup = game
        ? await fetchPrintingById(game, cardId)
        : await fetchPrintingByIdAcrossGames(cardId);
      if (lookup.status === "provider_unavailable") {
        return NextResponse.json(
          { success: false, message: `${lookup.label} is temporarily unavailable. Try again later.` },
          { status: 503 },
        );
      }
      if (lookup.status === "not_found") {
        return NextResponse.json({ success: false, message: "Card not found" }, { status: 404 });
      }
      card = await persistPrinting(lookup.card);
    }

    const key = { userId, cardId: card.id };
    const added = await prisma.watchlist.upsert({
      where: { userId_cardId: key },
      update: {},
      create: key,
    });
    return NextResponse.json(
      { success: true, data: added, message: "Card added to watchlist" },
      { status: 201 },
    );
  } catch (error) {
    console.error("Error adding to watchlist:", error);
    return NextResponse.json({ success: false, message: "Failed to add to watchlist" }, { status: 500 });
  }
}
