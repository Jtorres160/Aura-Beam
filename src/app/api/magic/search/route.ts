import { auth } from "@/auth";
import { defaults, searchQuery, type Printing } from "@/lib/magic/cards";
import { fetchProviderJson } from "@/lib/providers/http";
import { formatScryfallCard } from "@/lib/services/scryfall";

type Face = {
  image_uris?: { normal?: string; art_crop?: string };
  printed_name?: string;
  oracle_text?: string;
  mana_cost?: string;
};
type Card = Face & {
  card_faces?: Face[];
  prices?: Record<string, string | null>;
  type_line?: string;
  colors?: string[];
  cmc?: number;
};
function printing(source: Card): Printing {
  const c = formatScryfallCard(source);
  const face = source.card_faces?.[0];
  const image = source.image_uris ?? face?.image_uris;
  const price = (key: string) => {
    const n = Number(source.prices?.[key]);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  return {
    id: c.externalId,
    name: c.name,
    printed: source.printed_name || face?.printed_name || c.name,
    set: c.setCode ?? "",
    number: c.collectorNumber ?? "",
    lang: c.lang ?? "",
    rarity: c.rarity ?? "",
    type: source.type_line ?? "",
    colors: source.colors?.join("") ?? "",
    mana: source.cmc ?? 0,
    cost: source.mana_cost ?? face?.mana_cost ?? "",
    image: image?.normal ?? "",
    art: image?.art_crop ?? "",
    text: source.oracle_text ?? source.card_faces?.map((f) => f.oracle_text).join("\n") ?? "",
    usd: price("usd"),
    foil: price("usd_foil"),
    eur: price("eur"),
    eurFoil: price("eur_foil"),
    tix: price("tix"),
  };
}
export async function GET(req: Request) {
  if (!(await auth())?.user?.id) return new Response(null, { status: 401 });
  const p = new URL(req.url).searchParams;
  const q = searchQuery({ ...defaults, ...Object.fromEntries(p) });
  const page = Number(p.get("page") ?? 1);
  if (!q || !Number.isInteger(page) || page < 1 || page > 1000) return new Response(null, { status: 400 });
  const params = new URLSearchParams({ q, unique: "prints", order: "name", page: String(page) });
  try {
    const result = await fetchProviderJson<{ data: Card[]; has_more: boolean }>(
      "https://api.scryfall.com/cards/search?" + params,
      {
        headers: { "User-Agent": "AuraBeam/1.0", Accept: "application/json" },
        emptyStatuses: [404],
        maxAttempts: 1,
        timeoutMs: 7000,
      },
    );
    return Response.json({ cards: result?.data.map(printing) ?? [], more: result?.has_more ?? false });
  } catch {
    return new Response(null, { status: 503 });
  }
}
