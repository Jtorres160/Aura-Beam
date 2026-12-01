import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { collectionWriteKey, countBulkCardIds, writeCollectionCards } from "@/lib/collections/collection-quantities";

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    const body = await req.json().catch(() => null);
    const cardIds = body?.cardIds;
    const counts = countBulkCardIds(cardIds);

    if (!counts) {
      return NextResponse.json({ success: false, message: "Provide between 1 and 250 valid card IDs." }, { status: 400 });
    }

    const header = req.headers.get("Idempotency-Key");
    const key = collectionWriteKey(header);
    if (header !== null && !key) {
      return NextResponse.json({ success: false, message: "Invalid save identifier." }, { status: 400 });
    }
    const write = await writeCollectionCards(userId, "bulk", counts, key);
    if (write.status === "missing") {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    if (write.status === "conflict") {
      return NextResponse.json({ success: false, message: "This save already belongs to another batch." }, { status: 409 });
    }
    return NextResponse.json(write.response, { status: 201 });
  } catch (error) {
    console.error("Error adding bulk cards to collection:", error);
    return NextResponse.json(
      { success: false, message: "Failed to add bulk cards to collection" },
      { status: 500 }
    );
  }
}
