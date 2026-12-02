import {
  DAY, scopeKey, type HistorySeries, type MarketQuote, type Sale, type SalesSummary,
} from "@/lib/pricing/model";

/** Each window is scoped to one source, currency, variant, condition or grade. */
export function summarizeSales(sales: Sale[], days: number, now: number): SalesSummary[] {
  const groups = new Map<string, Sale[]>();
  const seen = new Set<string>();
  for (const sale of sales) {
    const time = Date.parse(sale.soldAt);
    if (!Number.isFinite(time) || time > now || time < now - days * DAY ||
      !Number.isFinite(sale.amount) || sale.amount <= 0) continue;
    const id = JSON.stringify([sale.source, sale.saleId]);
    if (seen.has(id)) continue;
    seen.add(id);
    const key = JSON.stringify([sale.source, scopeKey(sale)]);
    const group = groups.get(key) ?? [];
    group.push(sale);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => {
    group.sort((a, b) => b.soldAt.localeCompare(a.soldAt) || a.saleId.localeCompare(b.saleId));
    const { variant, condition, grader, grade, currency, source, soldAt, amount, sourceUpdatedAt } = group[0];
    const prices = group.map((sale) => sale.amount).sort((a, b) => a - b);
    const middle = Math.floor(prices.length / 2);
    return {
      variant, condition, grader, grade, currency, source, days, count: group.length,
      average: prices.reduce((sum, price) => sum + price, 0) / prices.length,
      median: prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2,
      low: prices[0], high: prices[prices.length - 1], latestAmount: amount,
      latestSoldAt: soldAt, firstSoldAt: group[group.length - 1].soldAt,
      ...(sourceUpdatedAt ? { sourceUpdatedAt } : {}),
    };
  });
}

export function historySeries(observations: { at: string; quotes: MarketQuote[] }[]): HistorySeries[] {
  const series = new Map<string, HistorySeries>();
  for (const { at, quotes } of observations) {
    for (const item of quotes) {
      if (item.market === null) continue;
      const id = JSON.stringify([item.source, item.match, scopeKey(item)]);
      const entry = series.get(id) ?? {
        id, source: item.source, variant: item.variant, currency: item.currency,
        grader: item.grader, grade: item.grade, condition: item.condition, points: [],
      };
      entry.points.push({ at, value: item.market });
      series.set(id, entry);
    }
  }
  return [...series.values()].map((entry) => ({
    ...entry, points: [...new Map(entry.points.map((point) => [point.at, point])).values()].sort((a, b) => a.at.localeCompare(b.at)),
  }));
}

export function snapshotChanges(quote: MarketQuote, series: HistorySeries[]) {
  const id = JSON.stringify([quote.source, quote.match, scopeKey(quote)]);
  const points = series.find((entry) => entry.id === id)?.points ?? [];
  const changes = { ...quote.changes };
  if (quote.market === null || quote.stale) return changes;
  for (const days of [7, 30, 90] as const) {
    if (changes[days] !== undefined) continue;
    const target = Date.parse(quote.observedAt) - days * DAY;
    // Daily snapshots can drift across the UTC boundary. Only use a point
    // within 24 hours of the target, never the earliest point as a substitute.
    const base = points.findLast((point) => Math.abs(Date.parse(point.at) - target) <= DAY);
    if (base) changes[days] = (quote.market / base.value - 1) * 100;
  }
  return changes;
}
