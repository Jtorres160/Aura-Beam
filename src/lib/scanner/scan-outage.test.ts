import { test } from "node:test";
import assert from "node:assert/strict";
import { scanOutage } from "@/lib/scanner/scan-outage";

test("vision outage offers manual recovery without exposing provider billing", () => {
  assert.deepEqual(scanOutage(503, "ocr", "account has no credits", 0), {
    screen: "error", message: "Card recognition is temporarily unavailable.",
  });
});

test("vision and catalog outages send queued scans to review", () => {
  assert.equal(scanOutage(503, "ocr", "offline", 1)?.screen, "bulk-review");
  assert.deepEqual(scanOutage(503, "provider-unavailable", "Catalog offline", 3), {
    screen: "bulk-review", message: "Catalog offline",
  });
});

test("rate limits and misses retain their own handling", () => {
  assert.equal(scanOutage(429, "ocr", "pause", 1), null);
  assert.equal(scanOutage(404, "no-card", "retry", 0), null);
});
