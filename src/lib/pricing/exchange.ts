import { DAY } from "@/lib/pricing/model";

export const ECB_RATES_URL = "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html";
const FEED = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

type ReferenceRates = { date: string; perEuro: Record<string, number> };

export function parseReferenceRates(xml: string, now = Date.now()): ReferenceRates | null {
  const date = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  const time = Date.parse(date ?? "");
  // The ECB does not publish on weekends or TARGET holidays.
  if (!date || !Number.isFinite(time) || time > now || now - time > 7 * DAY) return null;
  const perEuro: Record<string, number> = { EUR: 1 };
  for (const match of xml.matchAll(/<Cube\s+currency=['"]([A-Z]{3})['"]\s+rate=['"](\d+(?:\.\d+)?)['"]\s*\/>/g)) {
    const value = Number(match[2]);
    if (!Number.isFinite(value) || value <= 0 || Object.hasOwn(perEuro, match[1])) return null;
    perEuro[match[1]] = value;
  }
  return perEuro.USD ? { date, perEuro } : null;
}

export function convertTotalsToUsd(totals: Record<string, number>, rates: ReferenceRates) {
  let amount = 0;
  for (const [currency, value] of Object.entries(totals)) {
    const rate = rates.perEuro[currency];
    if (!Number.isFinite(value) || value < 0 || !rate || rate <= 0) return null;
    amount += value * rates.perEuro.USD / rate;
  }
  return Number.isFinite(amount) ? { amount, date: rates.date } : null;
}

export async function referenceRates(timeout=4000) {
  try {
    const response = await fetch(FEED, { signal: AbortSignal.timeout(timeout), next: { revalidate: 3_600 } });
    return response.ok ? parseReferenceRates(await response.text()) : null;
  } catch {
    return null;
  }
}

export async function referenceUsdEstimate(totals: Record<string, number>) {
  if (!Object.keys(totals).some((currency) => currency !== "USD")) return null;
  const rates = await referenceRates(1200);
  return rates ? convertTotalsToUsd(totals, rates) : null;
}
