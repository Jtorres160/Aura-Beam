import assert from "node:assert/strict";
import test from "node:test";
import { SmartCaptureMachine, STABILITY_DWELL_MS } from "@/lib/scanner/smart-capture";

test("preview restarts retain the last captured appearance and fresh sessions clear it", () => {
  const machine = new SmartCaptureMachine();
  const hash = { hi: 2, lo: 7 };
  machine.settle(0, hash, true);
  machine.restart();
  machine.step(10, true, () => hash);
  assert.equal(machine.step(10 + STABILITY_DWELL_MS, true, () => hash).action, "none");
  machine.reset();
  machine.step(20, true, () => hash);
  assert.equal(machine.step(20 + STABILITY_DWELL_MS, true, () => hash).action, "capture");
});
