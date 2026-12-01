import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { isDevAuthBypassEnabled } from "@/lib/auth-dev-bypass";
import { prisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.origin) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
  }
  if (isDevAuthBypassEnabled()) {
    return NextResponse.json({ success: false, message: "Development auth bypass has no sessions to revoke." }, { status: 409 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await prisma.user.updateMany({
      where: { id: session.user.id },
      data: { sessionVersion: { increment: 1 } },
    });
    if (result.count !== 1) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[auth] Failed to revoke sessions:", error);
    return NextResponse.json({ success: false, message: "Could not sign out all devices. Try again." }, { status: 503 });
  }
}
