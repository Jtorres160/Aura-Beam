import assert from "node:assert/strict";
import test from "node:test";
import { visibleScanEvidence } from "@/lib/scanner/visible-evidence";

test("shows only supplied OCR observations", () => {
  assert.deepEqual(visibleScanEvidence({ name: "  Sol Ring ", setCode: "", collectorNumber: "123", confidence: 1 }), [
    "Name read: Sol Ring", "Collector number read: 123",
  ]);
  assert.deepEqual(visibleScanEvidence(null), []);
  assert.deepEqual(visibleScanEvidence({ name: 42 }), []);
});
