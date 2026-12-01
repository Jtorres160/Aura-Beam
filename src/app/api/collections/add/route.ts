import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { fetchPrintingById, fetchPrintingByIdAcrossGames } from "@/lib/scanner/candidates";
import { messageForUnavailableAdd } from "@/lib/scanner/failure";
import { recordScanConfirmation } from "@/lib/scanner/scan-outcome-label";
import { collectionWriteKey, writeCollectionCards } from "@/lib/collections/collection-quantities";
import { persistPrinting } from "@/lib/cards/persist-printing";

/**
 * Resolve an external card reference to a normalized printing. If the caller
 * named the game we go straight to its source; otherwise we probe each in turn.
 *
 * Both branches return a truth claim rather than a nullable card (Phase
 * 5.13C) — the judgement about what a silent provider means belongs to the
 * candidate layer, not to a route.
 */
async function resolvePrinting(externalId: string, game?: string) {
  return game
    ? await fetchPrintingById(game, externalId)
    : await fetchPrintingByIdAcrossGames(externalId);
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const body = await req.json().catch(() => null);
    const cardId: string | undefined = body?.cardId;
    // Optional — lets us skip straight to the right source instead of probing.
    const game: string | undefined = typeof body?.game === "string" ? body.game : undefined;
    // Optional — the scan this add came from, so an auto-accepted match learns
    // whether the collector kept it. Absent for adds from search, the card page,
    // or anywhere else that isn't a scan review screen.
    const scanId: string | undefined = typeof body?.scanId === "string" ? body.scanId : undefined;

    if (typeof cardId !== "string" || !cardId || cardId.length > 128 || cardId.trim() !== cardId) {
      return NextResponse.json({ success: false, message: "Card ID is required" }, { status: 400 });
    }

    const header = req.headers.get("Idempotency-Key");
    const key = collectionWriteKey(header);
    if (header !== null && !key) {
      return NextResponse.json({ success: false, message: "Invalid save identifier." }, { status: 400 });
    }

    // 2. Verify card exists locally OR fetch and insert from the card's own
    // source database. The lookup is game-agnostic (by local id OR externalId);
    // the external fetch is game-aware via fetchPrintingById, so an MTG or
    // Yu-Gi-Oh card is never mistakenly looked up against the Pokémon API.
    let card = await prisma.card.findFirst({
      where: {
        OR: [{ id: cardId }, { externalId: cardId }],
      },
    });

    if (!card) {
      const lookup = await resolvePrinting(cardId, game);

      // Phase 5.13C: a source that went quiet gets a 503, not the 404 that
      // asserts the card isn't real. We didn't fail to find it; we failed to ask.
      if (lookup.status === "provider_unavailable") {
        console.warn(
          `[Collections] ⚠ Cannot add ${cardId} — ${lookup.label} unavailable (${lookup.reason})`
        );
        return NextResponse.json(
          {
            success: false,
            stage: "provider-unavailable",
            message: messageForUnavailableAdd([lookup.label]),
            unavailableSources: [lookup.label],
          },
          { status: 503 }
        );
      }

      if (lookup.status === "not_found") {
        return NextResponse.json({ success: false, message: "Card not found in local DB or external API" }, { status: 404 });
      }

      card = await persistPrinting(lookup.card);
    }

    // Ensure we use the local DB ID for the collection entry, not the external one
    const write = await writeCollectionCards(userId, "single", new Map([[card.id, 1]]), key);
    if (write.status === "missing") {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    if (write.status === "conflict") {
      return NextResponse.json({ success: false, message: "This save already belongs to another card." }, { status: 409 });
    }

    // Confirmation label (Scanner V2): the collector kept what the scan
    // accepted. Strictly observational and strictly last — it runs after the
    // add has fully succeeded, updates only that scan's telemetry JSON, and can
    // neither create a ScanHistory row nor fail this response. `card.externalId`
    // is what was ACTUALLY added; comparing it to the scan's own
    // acceptedExternalId is what separates a confirmation from an overturn.
    // A locally-created Card without an externalId cannot be compared against
    // the scan's accepted printing, so there is nothing truthful to record —
    // skip rather than write a label that names no card.
    if (!write.replay && scanId && card.externalId) {
      await recordScanConfirmation({
        scanId,
        userId,
        externalId: card.externalId,
        game: card.game,
      });
    }

    return NextResponse.json(write.response, { status: 201 });
  } catch (error) {
    console.error("Error adding card to collection:", error);
    return NextResponse.json(
      { success: false, message: "Failed to add card to collection" },
      { status: 500 }
    );
  }
}
