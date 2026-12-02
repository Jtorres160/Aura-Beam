import assert from "node:assert/strict";
import test from "node:test";
import { acceptDecision, disambiguateDecision } from "@/lib/scanner/decision";
import { reading, type CandidatePrinting } from "@/lib/scanner/evidence";
import { hasPrintingConflict, rankReviewCandidates, verifyScanDecision } from "@/lib/scanner/verify-decision";

const candidate: CandidatePrinting = {
  externalId: "swsh5-57", game: "POKEMON", name: "Baltoy", setName: "Battle Styles",
  collectorNumber: "57", rarity: "Common", imageUrl: null, thumbnailUrl: null, price: { marketPrice: null },
};

test("confirmed normalization agrees, but explicit numerator or denominator conflicts require review", () => {
  const full = { setCode: "swsh5", collectorNumber: "057/163" };
  const read = (value: string) => ({ collectorNumber: reading(value, 0.85, "ocr-strip") });
  assert.equal(hasPrintingConflict("POKEMON", full, { ...read("57"), setCode: reading("BST", 0.85, "ocr-strip") }), false);
  assert.equal(hasPrintingConflict("POKEMON", full, read("73/163")), true);
  assert.equal(hasPrintingConflict("POKEMON", full, read("57/180")), true);
  assert.equal(hasPrintingConflict("MTG", { ...full, setCode: "AFC" }, { setCode: reading("CMM", 0.85, "ocr-strip") }), true);
});

test("a disagreeing read or returned printing never auto-accepts, while alternatives remain visible", () => {
  const accepted = acceptDecision(candidate, "set-cn-verified");
  const options = [candidate, { ...candidate, externalId: "different-set-43", collectorNumber: "43" }];
  const reviewed = verifyScanDecision(accepted, { name: "Baltoy", collectorNumber: "57", conflict: true }, options);
  assert.equal(reviewed.action, "disambiguate");
  assert.deepEqual(reviewed.candidates, options);
  assert.equal(verifyScanDecision(accepted, { name: "Baltoy", collectorNumber: "43", conflict: false }, options).action, "disambiguate");
  assert.equal(verifyScanDecision(accepted, { name: "Beldum", collectorNumber: "57", conflict: false }, options).action, "disambiguate");
  assert.equal(verifyScanDecision(accepted, { name: "Baltoy", collectorNumber: "057/163", conflict: false }, options), accepted);
});

test("collector number and printed total move a plausible reprint up the review list without accepting it", () => {
  const other = { ...candidate, externalId: "other-57", setPrintedSize: 189 };
  const expected = { ...candidate, setPrintedSize: 163 };
  const review = disambiguateDecision([other, expected]);
  const fields = { setCode: "", collectorNumber: "057/163", conflict: false };
  const ranked = rankReviewCandidates(review, fields);
  assert.equal(ranked.action, "disambiguate");
  assert.deepEqual(ranked.candidates, [expected, other]);
  assert.equal(rankReviewCandidates(review, { ...fields, conflict: true }), review);
});
