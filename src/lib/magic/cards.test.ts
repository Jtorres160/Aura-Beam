import { test } from "node:test";
import assert from "node:assert/strict";
import {
  converted,
  defaults,
  languages,
  line,
  matches,
  searchQuery,
  shuffle,
  statistics,
  validLines,
  type Printing,
} from "@/lib/magic/cards";
import { articles, parseBook, rulesLink } from "@/lib/magic/feeds";
import { destination } from "@/lib/magic/destination";
import { tradeTotal } from "@/lib/magic/trade";
const card: Printing = {
  id: "12345678-aaaa-bbbb-cccc-012345678901",
  name: "Test",
  printed: "Prüfung",
  lang: "de",
  set: "abc",
  number: "5",
  type: "Instant",
  rarity: "common",
  mana: 1,
  colors: "R",
  art: "",
  image: "",
  cost: "{R}",
  text: "",
  usd: 0.2,
  eur: 0.3,
  foil: null,
  eurFoil: null,
  tix: null,
};
test("filters distinguish language, type, set and color, including diacritics", () => {
  const filters = { ...defaults, q: "Prufung", set: "ABC", lang: "de", type: "Instant", color: "R" };
  assert.ok(matches(card, filters));
  assert.ok(!matches(card, { ...filters, color: "C" }));
  for (const lang of Object.keys(languages))
    assert.match(searchQuery({ ...filters, lang })!, new RegExp("lang:" + lang));
  assert.equal(searchQuery({ ...filters, set: "a b" }), null);
  assert.equal(searchQuery({ ...filters, lang: "xxx" }), null);
});
test("deck storage validates quantities, identities and image origins", () => {
  const entry = line(card);
  assert.ok(validLines([entry]));
  for (const invalid of [
    [entry, entry],
    [{ ...entry, qty: -1 }],
    [{ ...entry, qty: 1.2 }],
    [{ ...entry, image: "https://example.com/a" }],
    [{ ...entry, qty: 251 }],
    null,
    [{}],
  ])
    assert.ok(!validLines(invalid));
});
test("mana chart weights copies, groups expensive spells and excludes lands", () => {
  const rows = [
    { ...line(card), qty: 3 },
    { ...line(card), mana: 9, colors: "UR" },
    { ...line(card), type: "Basic Land", qty: 5, mana: 0 },
  ];
  const { curve, average, byType, byColor } = statistics(rows);
  assert.equal(curve[1], 3);
  assert.equal(curve[7], 1);
  assert.equal(average, 3);
  assert.equal(byType.Land, 5);
  assert.equal(byColor.U, 1);
  assert.equal(byColor.R, 4);
  assert.equal(statistics([]).average, null);
  const copy = shuffle(rows, () => 0);
  assert.deepEqual(copy, [rows[1], rows[2], rows[0]]);
});
test("trade totals preserve unknown prices and use only matching finishes", () => {
  const offer = { card, qty: 3, foil: false, custom: "" };
  assert.equal(tradeTotal([offer], "USD", "usd"), 0.6);
  assert.equal(tradeTotal([offer], "USD", "eur"), null);
  assert.equal(tradeTotal([offer], "USD", "eur", { EUR: 1, USD: 1.2 }), 1.08);
  assert.equal(tradeTotal([{ ...offer, foil: true }], "USD", "usd"), null);
  assert.equal(tradeTotal([{ ...offer, foil: true, custom: "0" }], "USD", "usd"), 0);
  assert.equal(tradeTotal([{ ...offer, custom: "-10" }], "USD", "usd"), null);
  assert.equal(converted(null, "EUR", "USD", { EUR: 1, USD: 1.1 }), null);
});
test("feed adapter keeps only source-origin stories and discovers dated rules files", () => {
  const rss = (url: string) =>
    "<item><title>A &amp; B</title><link>" + url + "</link><pubDate>2026-01-01</pubDate></item>";
  assert.equal(articles(rss("https://edhrec.com/articles/a"), "EDHREC")[0].title, "A & B");
  const encoded = rss("https://edhrec.com/articles/a").replace("A &amp; B", "Magic&#039;s decks &#x2014; today&#8230;");
  assert.equal(articles(encoded, "EDHREC")[0].title, "Magic's decks — today…");
  assert.deepEqual(articles(rss("https://example.com"), "EDHREC"), []);
  assert.match(
    rulesLink('href="https://media.wizards.com/2026/downloads/MagicCompRules 20261106.txt"'),
    /%20/,
  );
  assert.throws(() => rulesLink('href="https://example.com/MagicCompRules.txt"'));
  assert.throws(() => parseBook("Maintenance"));
});
test("login redirects are restricted to Aura routes", () => {
  assert.equal(destination("?from=%2Fdecks"), "/decks");
  assert.equal(destination("?from=//example.com"), "/home");
});
