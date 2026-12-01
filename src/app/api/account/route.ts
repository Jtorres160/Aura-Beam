import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { dbRetry, prisma } from "@/lib/prisma";

export async function DELETE() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  const userId = session.user.id;
  const email = session.user.email?.toLowerCase().trim() || null;

  try {
    await dbRetry(() =>
      prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
        if (rows.length === 0) return;
        await tx.scanFeedback.deleteMany({ where: { userId } });
        await tx.captureRejection.deleteMany({ where: { userId } });
        await tx.scanHistory.deleteMany({ where: { userId } });
        await tx.watchlist.deleteMany({ where: { userId } });
        await tx.notification.deleteMany({ where: { userId } });
        await tx.portfolioSnapshot.deleteMany({ where: { userId } });
        await tx.deck.deleteMany({ where: { userId } });

        await tx.collectionCard.deleteMany({
          where: { collection: { userId } },
        });
        await tx.collection.deleteMany({ where: { userId } });

        await tx.folder.updateMany({
          where: { userId },
          data: { parentId: null },
        });
        await tx.folder.deleteMany({ where: { userId } });

        await tx.account.deleteMany({ where: { userId } });
        await tx.session.deleteMany({ where: { userId } });
        if (email) {
          await tx.verificationToken.deleteMany({ where: { identifier: email } });
        }

        await tx.user.delete({ where: { id: userId } });
      })
    );

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("[Account] Failed to delete account:", error);
    return NextResponse.json(
      {
        success: false,
        message: "We could not delete your account right now. Please try again or contact support.",
      },
      { status: 500 }
    );
  }
}
