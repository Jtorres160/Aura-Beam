import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { getOrCreatePrimaryCollection } from "@/lib/collections/collection-quantities";
import { getCollectionValuation } from "@/lib/pricing/collection";
import { referenceUsdEstimate } from "@/lib/pricing/exchange";

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const primary = await getOrCreatePrimaryCollection(userId);
    if (!primary) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    const card = new URL(request.url).searchParams.get("card");
    const collection = await prisma.collection.findUnique({
      where: { id: primary.id, userId },
      include: {
        cards: {
          ...(card ? { where: { OR: [{ cardId: card }, { card: { externalId: card } }] } } : {}),
          include: {
            pricingLots: {
              orderBy: { id: "asc" },
              select: { quantity: true, variant: true, condition: true, grader: true, grade: true, certification: true, verifiedAt: true },
            },
            card: {
              include: {
                prices: true,
              },
            },
          },
          orderBy: {
            addedAt: 'desc',
          },
        },
      },
    });

    const valuation = await getCollectionValuation(collection?.cards ?? []).catch(() => {
      console.warn("[pricing] collection valuation unavailable");
      return null;
    });
    return NextResponse.json({
      success: true,
      data: collection,
      valuation,
      usdReference: !card && valuation ? await referenceUsdEstimate(valuation.totals) : null,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Error fetching collection:", error);
    return NextResponse.json(
      { success: false, message: "Failed to fetch collection" },
      { status: 500 }
    );
  }
}
