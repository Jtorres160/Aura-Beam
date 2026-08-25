// Scanner market-price truth: missing data must never render as "$0.00".
//
// This is a source-level regression because the project does not currently have
// a React render-test harness for the scanner page. It pins the exact bypass
// that regressed: manual `toFixed(2) || "0.00"` formatting in scanner UI.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("scanner result and bulk review use formatMarketPrice instead of '$0.00' fallbacks", () => {
  const source = readFileSync(new URL("../../app/(app)/scanner/page.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(source, /prices\?\.marketPrice\?\.toFixed\(2\)\s*\|\|\s*"0\.00"/);
  assert.match(source, /formatMarketPrice\(scanResult\.prices\?\.marketPrice\)/);
  assert.match(source, /formatMarketPrice\(card\.prices\?\.marketPrice\)/);
  assert.match(source, /No market data/);
});
