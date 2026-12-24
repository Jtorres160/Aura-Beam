import { converted, type Printing } from "@/lib/magic/cards";
export type Offer = { card: Printing; qty: number; foil: boolean; custom: string };
export function tradeTotal(
  offer: Offer[],
  currency: string,
  market: "usd" | "eur",
  rates?: Record<string, number>,
) {
  let cents = 0;
  for (const o of offer) {
    const key = o.foil ? (market === "usd" ? "foil" : "eurFoil") : market;
    const value = o.custom.trim()
      ? Number(o.custom)
      : converted(o.card[key], market.toUpperCase(), currency, rates);
    if (value === null || value < 0 || !Number.isFinite(value) || !Number.isInteger(o.qty) || o.qty < 1)
      return null;
    cents += Math.round(value * 100) * o.qty;
  }
  return Number.isSafeInteger(cents) ? cents / 100 : null;
}
