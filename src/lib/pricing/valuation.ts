import {
  isCondition, type HoldingLot, type MarketQuote, type PricingIdentity, type ProviderQuotes,
} from "@/lib/pricing/model";

export type HoldingInput = {
  id: string;
  cardId: string;
  quantity: number;
  condition: string | null;
  card: { name: string; game: string };
  pricingLots: ValuationLot[];
};

export type ValuationLot = HoldingLot & { verifiedAt?: string };
type Value = Record<string, number>;
export type LineValuation = {
  values: Value;
  pricedCopies: number;
  missingCopies: number;
  finishRange?: { low: number; high: number; currency: string };
  lots: { lot: ValuationLot; estimates: MarketQuote[] }[];
};

function chooseEstimates(lot: HoldingLot, quotes: MarketQuote[]) {
  const selected = new Map<string, MarketQuote>();
  // Prefer condition-/grade-specific direct feeds. Ties use recency.
  const ranks = ["Scrydex", "TCG API · TCGplayer", "TCGplayer via TCGdex", "TCGplayer via Pokémon TCG API", "Scryfall", "PriceCharting", "PokeInvest"];
  const ordered = [...quotes].sort((a, b) => {
    const ar = ranks.indexOf(a.source);
    const br = ranks.indexOf(b.source);
    return (ar < 0 ? ranks.length : ar) - (br < 0 ? ranks.length : br) || b.observedAt.localeCompare(a.observedAt);
  });
  for (const item of ordered) {
    if (!item.stale && item.market !== null && item.variant === lot.variant &&
      item.condition === lot.condition && item.grader === lot.grader && item.grade === lot.grade &&
      !selected.has(item.currency)) selected.set(item.currency, item);
  }
  // A single holding contributes once. Use USD by default where available;
  // use its sole other native currency otherwise.
  const usd = selected.get("USD");
  return usd ? [usd] : selected.size === 1 ? [...selected.values()] : [];
}

function addValue(totals: Value, currency: string, value: number) {
  totals[currency] = (totals[currency] ?? 0) + value;
}

export function valueHoldings(
  holdings: HoldingInput[],
  markets: Map<string, { identity: PricingIdentity; data: ProviderQuotes }>,
) {
  const totals: Value = {};
  const raw: Value = {};
  const graded: Value = {};
  const verifiedGraded: Value = {};
  const games: Record<string, Value> = {};
  const entries: Record<string, LineValuation> = {};
  let pricedCopies = 0;
  let missingCopies = 0;
  let lastUpdated: string | null = null;
  for (const holding of holdings) {
    const market = markets.get(holding.cardId);
    const lots = [...holding.pricingLots];
    const remainder = holding.quantity - lots.reduce((sum, lot) => sum + lot.quantity, 0);
    if (remainder > 0) {
      const variants = market?.data.variants ?? [];
      const variant = market?.identity.game === "MTG" && variants.length === 1 ? variants[0].id : "";
      lots.push({ quantity: remainder, variant, grader: null, grade: null, certification: null,
        condition: isCondition(holding.condition) ? holding.condition : null });
    }
    const values: Value = {};
    const game = (games[market?.identity.game ?? holding.card.game] ??= {});
    const line: LineValuation = { values, pricedCopies: 0, missingCopies: 0, lots: [] };
    // Show the possible raw prices separately. An unconfirmed finish never enters totals.
    if (market?.identity.game === "POKEMON" && lots.length === 1 && !lots[0].variant && !lots[0].grader) {
      const { variants, quotes } = market.data;
      const prices = variants.flatMap(({id}) => chooseEstimates({...lots[0], variant:id},quotes))
        .filter(item => item.currency === "USD" && item.market !== null).map(item => item.market!);
      if (prices.length && prices.length === variants.length) {
        line.finishRange = { low:Math.min(...prices), high:Math.max(...prices), currency:"USD" };
      }
    }
    for (const lot of lots) {
      const estimates = lot.variant ? chooseEstimates(lot, market?.data.quotes ?? []) : [];
      line.lots.push({ lot, estimates });
      if (!estimates.length) {
        line.missingCopies += lot.quantity;
        missingCopies += lot.quantity;
        continue;
      }
      line.pricedCopies += lot.quantity;
      pricedCopies += lot.quantity;
      for (const item of estimates) {
        const total = item.market! * lot.quantity;
        addValue(values, item.currency, total);
        addValue(totals, item.currency, total);
        addValue(game, item.currency, total);
        addValue(lot.grader ? graded : raw, item.currency, total);
        if (lot.grader && lot.certification && lot.quantity === 1 && lot.verifiedAt) {
          addValue(verifiedGraded, item.currency, total);
        }
        const updated = item.sourceUpdatedAt ?? item.observedAt;
        if (lastUpdated === null || updated > lastUpdated) lastUpdated = updated;
      }
    }
    entries[holding.id] = line;
  }
  const mostValuable = Object.keys(totals).map((currency) => ({
    currency,
    cards: holdings.filter((holding) => entries[holding.id].values[currency] !== undefined)
      .map((holding) => ({ id: holding.id, cardId: holding.cardId, name: holding.card.name, amount: entries[holding.id].values[currency] }))
      .sort((a, b) => b.amount - a.amount).slice(0, 5),
  }));
  return {
    totals, byGame: games, raw, graded, verifiedGraded, entries, mostValuable, pricedCopies, missingCopies,
    cardsMissing: Object.values(entries).filter((entry) => entry.missingCopies > 0).length,
    lastUpdated,
  };
}

export type CollectionValuation = ReturnType<typeof valueHoldings>;
