// Run against a local development server with the explicit fixture flag and a
// disposable local database. No provider credentials or production data used.
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { PendingScannerWriteStore } from "@/lib/collections/pending-scanner-write";

const origin = process.argv[2] ?? "http://localhost:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));
const dbPort = Number(process.env.AURA_FIXTURE_DB_PORT ?? 38424);
assert.ok(Number.isInteger(dbPort) && dbPort >= 1024 && dbPort <= 65535);
process.env.DATABASE_URL = `postgresql://postgres:fixture-only@127.0.0.1:${dbPort}/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`;
process.env.DIRECT_URL = process.env.DATABASE_URL;
const request = (path, init) => fetch(new URL(path, origin), init);
const json = async (path, init) => {
  const response = await request(path, init);
  return { response, body: await response.json() };
};
const collection = async () => {
  const { response, body } = await json("/api/collections");
  assert.equal(response.status, 200, JSON.stringify(body));
  return body.data.cards;
};
const quantity = (cards, id) => cards.find((entry) => entry.cardId === id)?.quantity ?? 0;
const storageValues = new Map();
const storage = {
  getItem: (key) => storageValues.get(key) ?? null,
  setItem: (key, value) => { storageValues.set(key, value); },
  removeItem: (key) => { storageValues.delete(key); },
};

const session = await json("/api/auth/session");
assert.equal(session.body.user?.id, "dev-user", "Use only the development bypass on a disposable database");
const savedIds = new Set();
for (const game of ["MTG", "POKEMON", "YUGIOH"]) {
  const imageResponse = await request(`/api/dev/fixture-image/${game}`);
  assert.equal(imageResponse.status, 200);
  const image = `data:image/png;base64,${Buffer.from(await imageResponse.arrayBuffer()).toString("base64")}`;
  const scan = await json("/api/scanner/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image, game }) });
  assert.equal(scan.response.status, 200, JSON.stringify(scan.body));
  assert.equal(scan.body.fixture, true);
  assert.equal(scan.body.requiresDisambiguation, true);
  assert.match(scan.body.evidenceNote, /No live recognition.*market quote/);
  assert.equal(scan.body.candidates.length, 1);
  assert.equal(scan.body.candidates[0].price.marketPrice, null);
  const candidate = scan.body.candidates[0];
  const selection = await json("/api/scanner/save-selection", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ game, externalId: candidate.externalId, scanId: scan.body.scanId }),
  });
  assert.equal(selection.response.status, 200, JSON.stringify(selection.body));
  const card = selection.body.data;
  savedIds.add(card.id);
  assert.equal(card.game, game);
  assert.match(card.name, /^LOCAL FIXTURE/);
  assert.equal(card.prices.marketPrice, null);
  const before = quantity(await collection(), card.id);
  const store = new PendingScannerWriteStore(storage);
  const payload = { kind: "single", payload: { cardId: card.id, scanId: card.historyId } };
  const key = crypto.randomUUID();
  if (game === "MTG") {
    // The server commits, but the client never receives the acknowledgment.
    const lostResponse = async (path, init) => {
      const response = await request(path, init);
      assert.equal(response.status, 201, await response.text());
      throw new Error("simulated lost response after commit");
    };
    assert.equal((await store.save("dev-user", payload, () => key, lostResponse)).outcome, "retryable");
    assert.equal(quantity(await collection(), card.id), before + 1);
    const reloaded = new PendingScannerWriteStore(storage);
    assert.equal(reloaded.load("dev-user")?.key, key);
    const replay = await reloaded.retry("dev-user", request);
    assert.equal(replay?.outcome, "success");
    assert.equal(new PendingScannerWriteStore(storage).load("dev-user"), null);
  } else {
    assert.equal((await store.save("dev-user", payload, () => key, request)).outcome, "success");
  }
  assert.equal(quantity(await collection(), card.id), before + 1, `${game} must increase exactly once`);
  const detail = await json(`/api/cards/${card.id}`);
  assert.equal(detail.response.status, 200, JSON.stringify(detail.body));
  console.log(`${game}: image → fixture review → selection → save → collection → detail passed`);
  if (game === "MTG") console.log("MTG: lost response → reloaded pending key → retry without duplicate passed");
}

const original = Buffer.from(await (await request("/api/dev/fixture-image/MTG")).arrayBuffer());
const altered = await sharp(original).modulate({ brightness: 1.01 }).png().toBuffer();
const wrongImage = await json("/api/scanner/scan", { method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ image: `data:image/png;base64,${altered.toString("base64")}`, game: "MTG" }) });
assert.notEqual(wrongImage.body.fixture, true);
assert.equal(wrongImage.response.status >= 400, true);
const malformed = await json("/api/scanner/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: "not an image" }) });
assert.equal(malformed.response.status, 400);
const oversized = await json("/api/scanner/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: "A".repeat(4 * 1024 * 1024) }) });
assert.equal(oversized.response.status, 413);
assert.equal(savedIds.size, 3);
assert.equal((await collection()).filter((entry) => savedIds.has(entry.cardId)).length, 3);
console.log("Altered, malformed, and oversized images rejected safely.");

// Check the route ignores a caller-supplied account selector. The other user's
// rows remain inaccessible through the authenticated dev user's collection.
const db = new PrismaClient();
try {
  await db.user.upsert({ where: { id: "fixture-other-user" }, update: {}, create: { id: "fixture-other-user", email: "fixture-other@localhost" } });
  const other = await db.collection.upsert({ where: { id: "fixture-other-collection" }, update: {},
    create: { id: "fixture-other-collection", userId: "fixture-other-user", name: "Other user's cards" } });
  const secret = await db.card.upsert({ where: { externalId: "fixture-other-private-card" }, update: {}, create: {
    externalId: "fixture-other-private-card", name: "OTHER USER PRIVATE FIXTURE", game: "MTG", setName: "Private fixture",
  } });
  await db.collectionCard.upsert({ where: { collectionId_cardId: { collectionId: other.id, cardId: secret.id } }, update: {},
    create: { collectionId: other.id, cardId: secret.id, quantity: 1 } });
  const leaked = await collection();
  assert.equal(leaked.some((entry) => entry.cardId === secret.id), false);
  const selected = await json(`/api/collections?card=${encodeURIComponent(secret.id)}&userId=fixture-other-user`);
  assert.equal(selected.response.status, 200);
  assert.equal(selected.body.data.cards.length, 0);
  const ownCardId = [...savedIds][0];
  const ownBefore = quantity(await collection(), ownCardId);
  const attemptedCrossAccountSave = await json("/api/collections/add", {
    method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({ cardId: ownCardId, userId: "fixture-other-user", collectionId: other.id }),
  });
  assert.equal(attemptedCrossAccountSave.response.status, 201);
  assert.equal(quantity(await collection(), ownCardId), ownBefore + 1);
  assert.equal(await db.collectionCard.count({ where: { collectionId: other.id, cardId: ownCardId } }), 0);
  console.log("Authenticated collection reads and writes remain scoped to the current user.");
} finally {
  await db.$disconnect();
}
