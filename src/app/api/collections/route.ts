import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { getOrCreatePrimaryCollection } from "@/lib/collections/collection-quantities";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const primary = await getOrCreatePrimaryCollection(userId);
    if (!primary) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    const collection = await prisma.collection.findUnique({
      where: { id: primary.id, userId },
      include: {
        cards: {
          include: {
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

    return NextResponse.json({
      success: true,
      data: collection,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Error fetching collection:", error);
    return NextResponse.json(
      { success: false, message: "Failed to fetch collection" },
      { status: 500 }
    );
  }
}
