import { auth } from "@/auth";
import { articles, feeds, parseBook, rulesLink, rulesSite } from "@/lib/magic/feeds";
import { referenceRates } from "@/lib/pricing/exchange";
async function read(url: string, seconds: number) {
  const response = await fetch(url, { next: { revalidate: seconds }, signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Source unavailable");
  return response.text();
}
export async function GET(request: Request) {
  if (!(await auth())?.user?.id) return new Response(null, { status: 401 });
  try {
    switch (new URL(request.url).searchParams.get("view")) {
      case "catalog": {
        const response = await fetch("https://api.scryfall.com/bulk-data", {
          headers: { "User-Agent": "AuraBeam/1.0", Accept: "application/json" },
          signal: AbortSignal.timeout(6000),
          next: { revalidate: 3600 },
        });
        const bulk = await response.json();
        const url = bulk.data?.find((v: { type: string }) => v.type === "oracle_cards")?.jsonl_download_uri;
        if (
          typeof url !== "string" ||
          !url.startsWith("https://data.scryfall.io/oracle-cards/") ||
          !url.endsWith(".jsonl.gz")
        )
          break;
        return Response.json({ url });
      }
      case "news": {
        const results = await Promise.all(
          (Object.keys(feeds) as (keyof typeof feeds)[]).map(async (source) => {
            try {
              return articles(await read(feeds[source], 900), source);
            } catch {
              return [];
            }
          }),
        );
        const all = results.flat().sort((a, b) => b.date.localeCompare(a.date));
        if (all.length) return Response.json(all);
        break;
      }
      case "rules": {
        const url = rulesLink(await read(rulesSite, 3600));
        return Response.json({ ...parseBook(await read(url, 3600)), url });
      }
      case "rates": {
        const rates = await referenceRates();
        if (rates) return Response.json(rates);
        break;
      }
      default:
        return new Response(null, { status: 400 });
    }
  } catch {
    /* an upstream failure is not an empty data set */
  }
  return new Response(null, { status: 503 });
}
