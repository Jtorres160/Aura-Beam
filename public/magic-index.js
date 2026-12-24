// Runs off the UI thread. Store public card metadata only, never user holdings.
const database = new Promise((resolve, reject) => {
  const open = indexedDB.open("aura-public-magic", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("catalog");
  open.onerror = () => reject(open.error);
  open.onsuccess = () => resolve(open.result);
});
const normalize = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
let cached;
async function load() {
  if (cached) return cached;
  const db = await database;
  cached = await new Promise((resolve, reject) => {
    const r = db.transaction("catalog").objectStore("catalog").get("oracle");
    r.onsuccess = () => resolve(r.result ?? { cards: [] });
    r.onerror = () => reject(r.error);
  });
  return cached;
}
function compact(c) {
  const face = c.card_faces?.[0];
  const images = c.image_uris ?? face?.image_uris;
  const price = (k) => (Number(c.prices?.[k]) > 0 ? Number(c.prices[k]) : null);
  return {
    id: c.id,
    name: c.name,
    printed: c.printed_name || face?.printed_name || c.name,
    set: c.set,
    number: c.collector_number,
    lang: c.lang,
    rarity: c.rarity,
    type: c.type_line ?? "",
    colors: c.colors?.join("") ?? "",
    mana: c.cmc ?? 0,
    cost: c.mana_cost ?? face?.mana_cost ?? "",
    image: images?.normal ?? "",
    art: images?.art_crop ?? "",
    text: c.oracle_text ?? c.card_faces?.map((f) => f.oracle_text).join("\n") ?? "",
    usd: price("usd"),
    foil: price("usd_foil"),
    eur: price("eur"),
    eurFoil: price("eur_foil"),
    tix: price("tix"),
  };
}
async function download() {
  const source = await fetch("/api/magic/resources?view=catalog");
  if (!source.ok) throw new Error();
  const { url } = await source.json();
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error();
  const reader = response.body
    .pipeThrough(new DecompressionStream("gzip"))
    .pipeThrough(new TextDecoderStream())
    .getReader();
  let fragment = "";
  const cards = [];
  function add(s) {
    if (!s.trim()) return;
    cards.push(compact(JSON.parse(s)));
    if (cards.length % 2000 === 0) postMessage({ progress: cards.length });
  }
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (fragment + value).split("\n");
    fragment = lines.pop();
    for (const line of lines) add(line);
  }
  add(fragment);
  if (!cards.length) throw new Error();
  const next = { cards, date: new Date().toISOString().slice(0, 10) };
  const db = await database;
  await new Promise((resolve, reject) => {
    const tx = db.transaction("catalog", "readwrite");
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
    tx.objectStore("catalog").put(next, "oracle");
  });
  cached = next;
  postMessage({ saved: cards.length, date: next.date });
}
onmessage = async ({ data }) => {
  try {
    if (data.download) {
      await download();
      return;
    }
    const { cards, date } = await load();
    const { filters: f, seq } = data;
    const q = normalize(f.q.trim());
    const matches = cards.filter(
      (c) =>
        (!f.lang || c.lang === f.lang) &&
        normalize(c.name + " " + c.printed).includes(q) &&
        (!f.set || c.set === f.set.toLowerCase()) &&
        (!f.rarity || c.rarity === f.rarity) &&
        (!f.type || c.type.includes(f.type)) &&
        (!f.color || (f.color === "C" ? !c.colors : c.colors.includes(f.color))),
    );
    postMessage({ seq, date, total: cards.length, found: matches.length, cards: matches.slice(0, 175) });
  } catch {
    postMessage({ failed: true, seq: data.seq });
  }
};
