import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { discoverPhotos, preparePhoto } from "./photos.mjs";
import { normalizeScan } from "./scan.mjs";
import { compareHoldout, summarize } from "./score.mjs";
import { cleanLabel, suggestedGroups } from "./truth.mjs";

test("recursive discovery groups byte-identical files and JPEG EXIF rotates a derivative only", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "aura-photo-test-"));
  const nested = join(directory, "nested");
  await mkdir(nested);
  const original = join(directory, "a.jpg");
  const copy = join(nested, "copy.JPEG");
  const unsupported = join(nested, "readme.txt");
  t.after(async () => {
    for (const path of [copy, original, unsupported]) await unlink(path).catch(() => {});
    await rmdir(nested);
    await rmdir(directory);
  });
  const photo = await sharp({ create: { width: 12, height: 24, channels: 3, background: "navy" } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  await Promise.all([writeFile(original, photo), writeFile(copy, photo), writeFile(unsupported, "unsupported")]);
  const found = await discoverPhotos(directory);
  assert.equal(found.photos.length, 1);
  assert.equal(found.photos[0].files.length, 2);
  assert.equal(found.unsupported.length, 1);
  const ready = await preparePhoto(found.photos[0]);
  assert.equal(ready.metadata.orientation, 6);
  assert.equal(ready.metadata.displayWidth, 24);
  assert.equal(ready.metadata.displayHeight, 12);
  assert.equal((await sharp(ready.jpeg).metadata()).orientation, undefined);
  assert.deepEqual(await readFile(original), photo);
});

test("review labels require independent confirmation of exact printing details", () => {
  const label = cleanLabel({ status: "card", game: "POKEMON", name: "Pikachu", printingId: "base1-58" });
  assert.equal(label.source, "collector");
  assert.equal(label.printing, undefined);
  assert.throws(() => cleanLabel({ status: "card", game: "POKEMON", name: "Pikachu", printingConfirmed: true }), /exact printing/);
  assert.equal(cleanLabel({
    status: "card", game: "POKEMON", name: "Pikachu", printingConfirmed: true, printingId: "base1-58",
  }).printing.id, "base1-58");
  assert.equal(cleanLabel({ status: "negative", name: "Pikachu" }).name, undefined);
});

test("the normalizer preserves errors and unresolved Yu-Gi-Oh! printings", () => {
  const unknown = normalizeScan({ body: { stage: "provider-unavailable", cardName: "Unverified" }, httpStatus: 503, elapsed: 1200 });
  assert.equal(unknown.predicted, null);
  assert.equal(unknown.status, "error");
  const accepted = normalizeScan({
    body: { success: true, data: { game: "YUGIOH", name: "Trap Hole", set: "Example", rarity: "rare" } },
    httpStatus: 200, elapsed: 1000, row: { externalId: "1:2", collectorNumber: "42", setCode: "EX" },
  });
  assert.equal(accepted.predicted.candidateId, "1:2");
  assert.equal(accepted.predicted.printingId, null);
  assert.equal(accepted.predicted.set, null);
});

test("similar appearances plus matching suggestions create only a group hint", () => {
  const entry = (id, name, hash) => ({ id, scan: { predicted: { name, game: "POKEMON" }, photo: { hash } } });
  const matches = suggestedGroups([
    entry("anchor-012345", "Pikachu", "0000000000000001"),
    entry("near", "Pikachu", "0000000000000000"),
    entry("another-name", "Raichu", "0000000000000000"),
  ]);
  assert.equal(matches.get("anchor-012345"), matches.get("near"));
  assert.equal(matches.has("another-name"), false);
});

test("unreviewed results never count and verified negatives exclude infrastructure failures", () => {
  const card = { name: "Pikachu", game: "POKEMON", printingId: "base1-58" };
  const accepted = { status: "accepted", predicted: card, topThree: [card], latencyMs: 1100 };
  const entries = [
    { scan: accepted, label: null },
    { scan: accepted, label: { ...card, status: "card", printing: { id: card.printingId }, blur: "mild" } },
    { scan: accepted, label: { status: "negative" } },
    { scan: { status: "error" }, label: { status: "negative" } },
  ];
  const scores = summarize(entries);
  assert.equal(scores.reviewed, 3);
  assert.deepEqual(scores.printing, { correct: 1, total: 1, rate: 1 });
  assert.deepEqual(scores.falsePositive, { correct: 1, total: 1, rate: 1 });
  assert.equal(scores.byBlur.mild.cards, 1);
  assert.equal(summarize([{ scan: accepted }]).identity.rate, null);
  assert.deepEqual(summarize([{ scan: null }]).operation, { outcomes: { pending: 1 }, detectedGames: {} });
});

test("paired comparisons reject split leaks and exclude already-benchmarked photos", () => {
  const label = { status: "card", name: "Pikachu", game: "POKEMON", split: "holdout" };
  const entry = { id: "holdout-photo", scan: { status: "review" }, label };
  const old = { ...entry, id: "previous-photo", prior: true };
  const tuning = { id: "tuning-photo", label: { ...label, split: "tune" } };
  assert.throws(() => compareHoldout([entry, tuning], [entry]), /share a card or group/);
  assert.throws(() => compareHoldout([entry], [entry, tuning]), /share a card or group/);
  const paired = compareHoldout([entry, old], [entry, old]);
  assert.equal(paired.paired, 0);
  assert.equal(paired.previouslySeen, 2);
  const unrelated = { ...entry, id: "unrelated", label: { ...label, name: "Raichu" } };
  assert.equal(compareHoldout([entry, unrelated], [{ ...entry, tuning: true }, unrelated]).paired, 1);
});
