export const CONDITIONS = {
  NM: "Near Mint",
  LP: "Lightly Played",
  MP: "Moderately Played",
  HP: "Heavily Played",
  DMG: "Damaged",
} as const;

export const GRADERS = ["PSA", "BGS", "CGC"] as const;
export type Condition = keyof typeof CONDITIONS;
export type Grader = typeof GRADERS[number];
export type Game = "MTG" | "POKEMON" | "YUGIOH";

export interface PricingIdentity {
  game: Game;
  externalId: string;
  key: string;
}

export interface PricingScope {
  variant: string;
  condition: Condition | null;
  grader: Grader | null;
  grade: string | null;
  currency: string;
}

export interface PricingVariant {
  id: string;
  label: string;
  language: string;
  product?: { id: string; name: string; set: string; number: string; primary: boolean };
}

export interface MarketQuote extends PricingScope {
  source: string;
  sourceUrl?: string;
  match: string;
  market: number | null;
  listingLow: number | null;
  observedAt: string;
  sourceUpdatedAt: string | null;
  changes?: Partial<Record<7 | 30 | 90, number>>;
  /** A cached answer older than its configured refresh interval. */
  stale?: boolean;
}

export interface ProviderQuotes {
  partial?: boolean;
  variants: PricingVariant[];
  quotes: MarketQuote[];
  sales?: Sale[];
  history?: HistoricObservation[];
}

export type HistoricObservation = { at: string; quotes: MarketQuote[] };
export interface Sale extends PricingScope {
  source: string;
  saleId: string;
  soldAt: string;
  amount: number;
  sourceUrl?: string;
  sourceUpdatedAt?: string;
}

export interface SalesSummary extends PricingScope {
  source: string;
  days: number;
  count: number;
  average: number;
  median: number;
  low: number;
  high: number;
  firstSoldAt: string;
  latestSoldAt: string;
  latestAmount: number;
  sourceUpdatedAt?: string;
}

export interface HistorySeries extends PricingScope {
  id: string;
  source: string;
  points: { at: string; value: number }[];
}

export interface CardPricing extends Omit<ProviderQuotes, "sales" | "history"> {
  identity: PricingIdentity;
  sales: SalesSummary[];
  recentSales: Sale[];
  priorGrades?: {variant:string; currency:string; grader:Grader; grade:string; at:string; value:number}[];
  unavailable: boolean;
}

export interface HoldingLot {
  quantity: number;
  variant: string;
  condition: Condition | null;
  grader: Grader | null;
  grade: string | null;
  certification: string | null;
}

export const DAY = 86_400_000;
export const PSA_GRADES = Array.from({ length: 10 }, (_, i) => String(10 - i));
export const HALF_GRADES = Array.from({ length: 19 }, (_, i) => String(10 - i / 2));
export const NO_DATA = "No reliable data";

export function priceIdentity(game: string, id: string | null): PricingIdentity | null {
  if (!id) return null;
  if (game === "MTG" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
    return { game, externalId: id.toLowerCase(), key: `MTG:${id.toLowerCase()}` };
  }
  if (game === "POKEMON" && /^[a-z0-9]{2,20}-[a-z0-9]{1,20}$/i.test(id)) {
    return { game, externalId: id, key: `POKEMON:${id}` };
  }
  if (["YUGIOH", "YUGI", "YGO"].includes(game) && /^\d{1,10}(?::\d{1,10})?$/.test(id)) {
    return { game: "YUGIOH", externalId: id, key: `YUGIOH:${id}` };
  }
  return null;
}

export function gradeFor(grader: Grader, grade: unknown): string | null {
  const value = typeof grade === "number" || typeof grade === "string" ? String(grade) : "";
  if ((grader === "PSA" ? [...PSA_GRADES, "1.5", "2.5", "3.5", "4.5", "5.5", "6.5", "7.5", "8.5"] : HALF_GRADES).includes(value)) return value;
  return null;
}

export function isGrader(value: unknown): value is Grader {
  return typeof value === "string" && GRADERS.some((grader) => grader === value);
}

export function isCondition(value: unknown): value is Condition {
  return typeof value === "string" && Object.hasOwn(CONDITIONS, value);
}

export function isCurrency(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value);
}

export function formatMoney(amount: number | null | undefined, currency: string): string {
  if (amount == null) return NO_DATA;
  return new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "code" }).format(amount);
}

export function scopeKey(scope: PricingScope) {
  return JSON.stringify([scope.variant, scope.condition, scope.grader, scope.grade, scope.currency]);
}

export function variantLabel(id: string): string {
  const labels: Record<string, string> = {
    normal: "Normal", nonfoil: "Nonfoil", foil: "Foil", etched: "Etched foil",
    holofoil: "Holofoil", reverseholofoil: "Reverse holofoil",
    "1steditionholofoil": "1st Edition holofoil", "1steditionnormal": "1st Edition normal",
    firsteditionshadowlessholofoil: "1st Edition shadowless holofoil",
    unlimitedshadowlessholofoil: "Unlimited shadowless holofoil",
    unlimitedholofoil: "Unlimited holofoil",
  };
  return Object.hasOwn(labels, id) ? labels[id] : id.replace(/[-_]/g, " ");
}

export function parseHoldingLots(value: unknown): HoldingLot[] | null {
  if (!Array.isArray(value) || value.length > 40) return null;
  const lots: HoldingLot[] = [];
  const certs = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const { quantity, variant, condition, grader, grade, certification } = item;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000 ||
      typeof variant !== "string" || (variant !== "" && !/^[a-z0-9][a-z0-9_-]{0,95}$/.test(variant))) return null;

    if (grader == null) {
      if ((condition != null && !isCondition(condition)) || grade != null || certification != null) return null;
      lots.push({ quantity, variant, condition: condition ?? null, grader: null, grade: null, certification: null });
      continue;
    }
    if (!isGrader(grader) || condition != null) return null;
    const validGrade = gradeFor(grader, grade);
    if (!validGrade) return null;
    if (certification != null) {
      if (quantity !== 1 || typeof certification !== "string" || !/^[A-Z0-9-]{3,40}$/i.test(certification)) return null;
      const key = `${grader}:${certification.toUpperCase()}`;
      if (certs.has(key)) return null;
      certs.add(key);
    }
    lots.push({ quantity, variant, grader, grade: validGrade, condition: null, certification: certification ?? null });
  }
  return lots;
}
