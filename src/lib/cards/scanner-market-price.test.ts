// Scanner market-price truth: missing data must never render as "$0.00".
//
// This is a source-level regression because the project does not currently have
// a React render-test harness for the scanner page. It pins the exact bypass
// that regressed: manual `toFixed(2) || "0.00"` formatting in scanner UI.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("scanner loads market pricing separately from the accepted scan result", () => {
  const source = readFileSync(new URL("../../app/(app)/scanner/page.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(source, /prices\?\.marketPrice\?\.toFixed\(2\)\s*\|\|\s*"0\.00"/);
  assert.match(source, /<CardMarket key={scanResult.id} cardId={scanResult.id} game={scanResult.game} compact/);
  assert.doesNotMatch(source, /(?:scanResult|candidate|card)\.prices?\?\.marketPrice/);
});
