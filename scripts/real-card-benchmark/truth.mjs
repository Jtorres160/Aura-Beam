const GAMES = new Set(["MTG", "POKEMON", "YUGIOH"]);
const BLUR = new Set(["unknown", "clear", "mild", "moderate", "severe"]);
const LIGHTING = new Set(["unknown", "normal", "low", "shadow", "glare", "mixed"]);

const field = (value, max = 160) => typeof value === "string" ? value.trim().slice(0, max) : "";
export const normalizeName = (name) => (name ?? "").normalize("NFKD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export function cleanLabel(input) {
  if (!input || typeof input !== "object" || !["card", "negative", "unreadable"].includes(input.status)) {
    throw new Error("Choose card, negative, or unreadable.");
  }
  const label = {
    status: input.status,
    blur: BLUR.has(input.blur) ? input.blur : "unknown",
    lighting: LIGHTING.has(input.lighting) ? input.lighting : "unknown",
    group: field(input.group, 80) || null,
    split: ["tune", "holdout"].includes(input.split) ? input.split : null,
    notes: field(input.notes, 1200),
    reviewedAt: new Date().toISOString(),
    source: "collector",
  };
  if (label.status === "card") {
    const name = field(input.name);
    if (!name || !GAMES.has(input.game)) throw new Error("Enter the card's name and game.");
    label.name = name;
    label.game = input.game;
    if (input.printingConfirmed === true) {
      const id = field(input.printingId);
      const set = field(input.set);
      const setCode = field(input.setCode, 50);
      const collectorNumber = field(input.collectorNumber, 50);
      if (!id && (!(set || setCode) || !collectorNumber)) {
        throw new Error("An exact printing needs a provider ID or a set and collector number.");
      }
      label.printing = { id: id || null, set: set || null, setCode: setCode || null, collectorNumber: collectorNumber || null };
    }
  }
  return label;
}

function hamming(a, b) {
  let bits = BigInt("0x" + a) ^ BigInt("0x" + b);
  let count = 0;
  while (bits) { bits &= bits - 1n; count++; }
  return count;
}

/** Similarity is a review convenience. It never writes a label or a split. */
export function suggestedGroups(entries) {
  const anchors = new Map();
  const groups = new Map();
  for (const entry of entries) {
    const row = entry.scan;
    const card = row?.predicted;
    if (!card?.name || !card.game || !/^[a-f0-9]{16}$/.test(row.photo?.hash ?? "")) continue;
    const key = `${card.game}/${normalizeName(card.name)}`;
    const list = anchors.get(key) ?? [];
    const match = list.find((anchor) => hamming(anchor.hash, row.photo.hash) <= 7);
    if (match) {
      const group = "similar-" + match.id.slice(0, 10);
      groups.set(match.id, group);
      groups.set(entry.id, group);
    } else {
      list.push({ id: entry.id, hash: row.photo.hash });
      anchors.set(key, list);
    }
  }
  return groups;
}
