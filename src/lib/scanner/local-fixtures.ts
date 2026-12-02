import { createHash } from "node:crypto";
import sharp from "sharp";
import { isLocalDatabase } from "@/lib/auth-dev-bypass";
import type { CandidatePrinting, GameId } from "@/lib/scanner/evidence";

const LABELS: Record<GameId, { name: string; color: string }> = {
  MTG: { name: "Magic sample", color: "#74563d" },
  POKEMON: { name: "Pokémon sample", color: "#3d6280" },
  YUGIOH: { name: "Yu-Gi-Oh! sample", color: "#665184" },
};

export function localFixturesEnabled(): boolean {
  return process.env.NODE_ENV === "development" &&
    process.env.NEXT_PUBLIC_AURA_LOCAL_FIXTURES === "1" && isLocalDatabase();
}

export function fixtureById(externalId: string, game: string): CandidatePrinting | null {
  if (!localFixturesEnabled()) return null;
  const key = game as GameId;
  if (!Object.hasOwn(LABELS, key) || externalId !== `local-fixture-${key.toLowerCase()}`) return null;
  return {
    externalId,
    name: `LOCAL FIXTURE · ${LABELS[key].name}`,
    game: key,
    setName: "Local test fixture · no published set",
    setCode: null,
    collectorNumber: null,
    rarity: "UNVERIFIED",
    imageUrl: `/api/dev/fixture-image/${key}`,
    thumbnailUrl: `/api/dev/fixture-image/${key}`,
    price: { marketPrice: null },
  };
}

export async function fixtureImage(game: GameId): Promise<Buffer> {
  const label = LABELS[game];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="630" height="880" viewBox="0 0 630 880">
    <rect width="630" height="880" fill="#f4eee2"/><rect x="24" y="24" width="582" height="832" rx="20" fill="${label.color}"/>
    <rect x="47" y="47" width="536" height="786" rx="8" fill="#f4eee2"/>
    <text x="315" y="130" text-anchor="middle" font-family="sans-serif" font-size="35" fill="#2d2925">${label.name}</text>
    <rect x="77" y="190" width="476" height="400" fill="${label.color}"/>
    <text x="315" y="375" text-anchor="middle" font-family="sans-serif" font-size="33" fill="white">AURA LOCAL</text>
    <text x="315" y="425" text-anchor="middle" font-family="sans-serif" font-size="33" fill="white">FIXTURE</text>
    <text x="315" y="685" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#2d2925">Synthetic image · not a real card</text>
    <text x="315" y="755" text-anchor="middle" font-family="sans-serif" font-size="21" fill="#2d2925">No provider or market data</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function fixtureForImage(imageUrl: string): Promise<CandidatePrinting | null> {
  if (!localFixturesEnabled()) return null;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(imageUrl);
  if (!match) return null;
  const digest = createHash("sha256").update(Buffer.from(match[1], "base64")).digest("hex");
  for (const game of Object.keys(LABELS) as GameId[]) {
    const expected = createHash("sha256").update(await fixtureImage(game)).digest("hex");
    if (digest === expected) return fixtureById(`local-fixture-${game.toLowerCase()}`, game);
  }
  return null;
}
