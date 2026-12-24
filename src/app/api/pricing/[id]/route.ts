import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { checkPricingBurst } from "@/lib/rate-limit";
import { getCardPricing, getPricingHistory, includeSales, readPriceCache, loadPriceTargets, resolvePriceIdentity } from "@/lib/pricing/store";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ message: "Sign in to view pricing." }, { status: 401 });
  const limit = checkPricingBurst(session.user.id);
  if (!limit.ok) return NextResponse.json({ message: "Pricing request limit reached." },
    { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });

  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const range = query.get("range");
  const salesDays = Number(query.get("salesDays") ?? "90");
  if (id.length > 128 || !/^[a-zA-Z0-9:-]+$/.test(id) ||
    (range !== null && !["7", "30", "90", "365", "all"].includes(range)) ||
    ![7, 30, 90, 365].includes(salesDays)) {
    return NextResponse.json({ message: "Invalid pricing request." }, { status: 400 });
  }
  try {
    const identity = await resolvePriceIdentity(id, query.get("game"));
    if (!identity) return NextResponse.json({ message: "Printing unavailable." }, { status: 404 });
    const [target] = await loadPriceTargets([identity]);
    const variant = query.get("variant");
    if (variant && identity.game === "POKEMON") {
      const { cached } = await readPriceCache([target]);
      includeSales(target, cached, [variant]);
    }
    const data = range === null ? await getCardPricing(target, salesDays)
      : await getPricingHistory(target, range === "all" ? null : Number(range), undefined, true);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    console.error("[pricing] card data unavailable");
    return NextResponse.json({ message: "Pricing temporarily unavailable." }, { status: 503 });
  }
}
