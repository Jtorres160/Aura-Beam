import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { fixtureImage, localFixturesEnabled } from "@/lib/scanner/local-fixtures";
import type { GameId } from "@/lib/scanner/evidence";

export async function GET(_request: Request, context: { params: Promise<{ game: string }> }) {
  const { game } = await context.params;
  if (!localFixturesEnabled() || !["MTG", "POKEMON", "YUGIOH"].includes(game)) {
    return new NextResponse(null, { status: 404 });
  }
  if (!(await auth())?.user?.id) return new NextResponse(null, { status: 401 });
  return new NextResponse(new Uint8Array(await fixtureImage(game as GameId)), {
    headers: { "Content-Type": "image/png", "Cache-Control": "no-store", "X-Aura-Fixture": "local-only" },
  });
}
