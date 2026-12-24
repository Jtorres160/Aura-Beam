import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { fetchPrintingById, fetchPrintingByIdAcrossGames } from "@/lib/scanner/candidates";
import { normalizeGame } from "@/lib/search/identity";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const rawGame = req.nextUrl.searchParams.get("game");
    const game = normalizeGame(rawGame);
    if (rawGame && !game)
      return NextResponse.json({ success: false, message: "Unknown game" }, { status: 400 });

    // 1. Try to find the card in our local database first (by ID or externalId)
    const localCard = await prisma.card.findFirst({
      where: {
        ...(game && { game }),
        OR: [{ id: id }, { externalId: id }],
      },
      include: {
        prices: true,
        // Recorded snapshots only — the detail page's price chart plots stored
        // history and nothing else. There is no interpolation, no synthesized
        // baseline, and no "since launch" filler: a card with one snapshot gets
        // an honest "not enough history yet" state, not a flat line.
        //
        // Windowed to a year and capped so a long-tracked card can't return an
        // unbounded payload. Ascending so the client plots left-to-right
        // without re-sorting.
        priceHistory: {
          where: {
            recordedAt: { gte: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000) },
          },
          orderBy: { recordedAt: "asc" },
          take: 400,
          select: { marketPrice: true, recordedAt: true },
        },
      },
    });

    if (localCard) {
      return NextResponse.json({ success: true, data: localCard });
    }

    const lookup = game ? await fetchPrintingById(game, id) : await fetchPrintingByIdAcrossGames(id);
    if (lookup.status === "found") {
      const card = lookup.card;
      return NextResponse.json({
        success: true,
        data: { ...card, id: card.externalId, prices: card.price, priceHistory: [] },
      });
    }
    if (lookup.status === "provider_unavailable") {
      return NextResponse.json(
        { success: false, message: `${lookup.label} is temporarily unavailable.` },
        { status: 503 },
      );
    }
    return NextResponse.json({ success: false, message: "Card not found" }, { status: 404 });
  } catch (error) {
    console.error("Error fetching card details:", error);
    return NextResponse.json({ success: false, message: "Failed to fetch card details" }, { status: 500 });
  }
}
