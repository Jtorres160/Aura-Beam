import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { checkPricingBurst } from "@/lib/rate-limit";
import { refreshCollectionPricing, saveHoldingLots } from "@/lib/pricing/collection";
import { parseHoldingLots } from "@/lib/pricing/model";

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  const limit = checkPricingBurst(session.user.id);
  if (!limit.ok) return NextResponse.json({ message: "Pricing request limit reached." },
    { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  try {
    const body = await request.text();
    if (body.length > 16_384) return NextResponse.json({ message: "Too many holdings." }, { status: 413 });
    const input = JSON.parse(body);
    const lots = parseHoldingLots(input?.lots);
    if (!lots || typeof input.id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.id) ||
      !Number.isSafeInteger(input.revision) || input.revision < 0 || input.revision > 2_147_483_646 ||
      !Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 2_147_483_647) {
      return NextResponse.json({ message: "Invalid holding details." }, { status: 400 });
    }
    const result = await saveHoldingLots(session.user.id, input.id, input.revision, input.quantity, lots);
    if (result === "saved") return NextResponse.json({ success: true });
    if (result === "missing") return NextResponse.json({ message: "Holding unavailable." }, { status: 404 });
    if (result === "invalid") return NextResponse.json({ message: "Recorded copies exceed the owned quantity." }, { status: 400 });
    return NextResponse.json({ message: "This holding changed. Reload it before saving." }, { status: 409 });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ message: "Invalid holding details." }, { status: 400 });
    console.error("[pricing] holding write failed");
    return NextResponse.json({ message: "Could not save holding details." }, { status: 503 });
  }
}

export async function POST() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  const limit = checkPricingBurst(session.user.id);
  if (!limit.ok) return NextResponse.json({ message: "Pricing request limit reached." },
    { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  try {
    return NextResponse.json({ data: await refreshCollectionPricing(Date.now() + 5_000, session.user.id) });
  } catch {
    console.error("[pricing] collection refresh failed");
    return NextResponse.json({ message: "Could not refresh collection pricing." }, { status: 503 });
  }
}
