export const languages = {
  en: "English",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
  ru: "Русский",
  ja: "日本語",
};
export const colors = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colorless" };
export const types = [
  "Creature",
  "Instant",
  "Sorcery",
  "Artifact",
  "Enchantment",
  "Land",
  "Planeswalker",
  "Battle",
];
export const rarities = ["common", "uncommon", "rare", "mythic"];
export type Filters = { q: string; lang: string; set: string; type: string; color: string; rarity: string };
export const defaults: Filters = { q: "", lang: "en", set: "", type: "", color: "", rarity: "" };
export type Printing = {
  id: string;
  name: string;
  printed: string;
  set: string;
  number: string;
  lang: string;
  rarity: string;
  type: string;
  colors: string;
  mana: number;
  cost: string;
  image: string;
  art: string;
  text: string;
  usd: number | null;
  foil: number | null;
  eur: number | null;
  eurFoil: number | null;
  tix: number | null;
};
export type Line = Pick<
  Printing,
  "id" | "name" | "set" | "number" | "type" | "mana" | "colors" | "image" | "art" | "cost"
> & { qty: number };
export type Deck = { id: string; name: string; format: string; cards: Line[]; updatedAt: string };
export type Binder = { id: string; name: string; entryIds: string[]; updatedAt: string };
export function line(card: Printing): Line {
  const { id, name, set, number, type, mana, colors, image, art, cost } = card;
  return { id, name, set, number, type, mana, colors, image, art, cost, qty: 1 };
}
export function validLines(rows: unknown): rows is Line[] {
  return (
    Array.isArray(rows) &&
    rows.length <= 500 &&
    rows.every(
      (c) =>
        c &&
        typeof c === "object" &&
        Object.keys(c).length === 11 &&
        ["name", "set", "number", "type", "colors", "cost"].every(
          (k) => typeof c[k] === "string" && c[k].length <= 300,
        ) &&
        /^[WUBRG]{0,5}$/.test(c.colors) &&
        typeof c.id === "string" &&
        /^[a-f0-9-]{36}$/.test(c.id) &&
        [c.image, c.art].every(
          (src) =>
            typeof src === "string" &&
            src.length < 350 &&
            (!src || src.startsWith("https://cards.scryfall.io/")),
        ) &&
        Number.isInteger(c.qty) &&
        c.qty > 0 &&
        c.qty <= 250 &&
        Number.isFinite(c.mana) &&
        c.mana >= 0 &&
        c.mana <= 1000000,
    ) &&
    new Set(rows.map((c) => c.id)).size === rows.length &&
    count(rows) <= 1000
  );
}
export function count(rows: Line[]) {
  return rows.reduce((n, c) => n + c.qty, 0);
}
export function statistics(rows: Line[]) {
  const curve = Array<number>(8).fill(0);
  const byType: Record<string, number> = {};
  const byColor: Record<string, number> = {};
  let total = 0,
    spells = 0;
  for (const card of rows) {
    const front = card.type.split(" // ")[0].split(" — ")[0];
    const kind = front.includes("Land") ? "Land" : (types.find((t) => front.includes(t)) ?? "Other");
    byType[kind] = (byType[kind] ?? 0) + card.qty;
    if (kind === "Land") continue;
    curve[Math.min(7, Math.floor(card.mana))] += card.qty;
    total += card.mana * card.qty;
    spells += card.qty;
    for (const color of card.colors || "C") byColor[color] = (byColor[color] ?? 0) + card.qty;
  }
  return { curve, byType, byColor, average: spells ? total / spells : null };
}
export function shuffle<T>(items: T[], random = Math.random) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
export function matches(card: Printing, f: Filters) {
  const clean = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  return (
    card.lang === f.lang &&
    clean(card.name + " " + card.printed).includes(clean(f.q.trim())) &&
    (!f.set || card.set.toLowerCase() === f.set.toLowerCase()) &&
    (!f.rarity || card.rarity === f.rarity) &&
    (!f.type || card.type.includes(f.type)) &&
    (!f.color || (f.color === "C" ? !card.colors : card.colors.includes(f.color)))
  );
}
export function searchQuery(f: Filters) {
  const q = f.q.trim();
  if (
    q.length > 100 ||
    /["\\\x00-\x1F]/.test(q) ||
    !Object.hasOwn(languages, f.lang) ||
    !/^([a-z0-9]{2,8})?$/i.test(f.set) ||
    (f.color && !Object.hasOwn(colors, f.color)) ||
    (f.type && !types.includes(f.type)) ||
    (f.rarity && !rarities.includes(f.rarity))
  )
    return null;
  if (!q && !f.type && !f.color && !f.rarity && !f.set) return null;
  return [
    q && '"' + q + '"',
    "lang:" + f.lang,
    f.set && "set:" + f.set,
    f.type && "t:" + f.type,
    f.color && "c:" + f.color,
    f.rarity && "r:" + f.rarity,
  ]
    .filter(Boolean)
    .join(" ");
}
export function converted(amount: number | null, from: string, to: string, rates?: Record<string, number>) {
  if (amount === null || amount < 0 || !Number.isFinite(amount)) return null;
  if (from === to) return amount;
  if (!rates || !(rates[from] > 0 && rates[to] > 0)) return null;
  return (amount * rates[to]) / rates[from];
}
export function money(n: number | null, currency = "USD") {
  return n === null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
}
