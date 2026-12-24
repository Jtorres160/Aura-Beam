import { auth } from "@/auth";

type Quotes = { normal?: number; foil?: number };
type Product = { scryfall_id?: string; is_foil: string; price_retail: string; qty_retail: number };
// The source is a single bulk feed. Keep a compact index and coalesce concurrent cold starts.
async function load() {
  const response = await fetch("https://api.cardkingdom.com/api/v2/pricelist", {
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error();
  const { data, meta }: { data: Product[]; meta: { created_at: string } } = await response.json();
  const quotes = new Map<string, Quotes>();
  for (const p of data) {
    const id = p.scryfall_id;
    const price = Number(p.price_retail);
    if (!id || !(price > 0) || !(p.qty_retail > 0)) continue;
    const entry = quotes.get(id) ?? {};
    const key = p.is_foil === "true" ? "foil" : "normal";
    entry[key] = Math.min(entry[key] ?? Infinity, price);
    quotes.set(id, entry);
  }
  return { quotes, date: meta.created_at };
}
let index: Promise<Awaited<ReturnType<typeof load>> | null> | undefined;
let expires = 0;
export async function GET(request: Request) {
  if (!(await auth())?.user?.id) return new Response(null, { status: 401 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[a-f0-9-]{36}$/.test(id)) return new Response(null, { status: 400 });
  if (Date.now() > expires) {
    expires = Date.now() + 3600000;
    index = load().catch(() => {
      expires = Date.now() + 60000;
      return null;
    });
  }
  const result = await index;
  return result
    ? Response.json({ ...result.quotes.get(id), date: result.date })
    : new Response(null, { status: 503 });
}
