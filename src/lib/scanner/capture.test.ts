import assert from "node:assert/strict";
import test from "node:test";
import { assessQuality, captureSharpestFrame, computeCaptureRoi, guideStripStart, measureCaptureQuality, preferCaptureFrame } from "@/lib/scanner/capture";

test("a readable frame wins over a sharper dark or blown-out frame", () => {
  const usable = { sharpness: 45, brightness: 90, glare: 0 };
  for (const brightness of [12, 240]) {
    const unusable = { sharpness: 800, brightness, glare: 0 };
    assert.equal(preferCaptureFrame(usable, unusable), true);
    assert.equal(preferCaptureFrame(unusable, usable), false);
  }
});

test("low-glare usable frames take priority, and glare stays advisory for manual scans", () => {
  const glare = { sharpness: 550, brightness: 125, glare: 0.12 };
  const clean = { sharpness: 450, brightness: 122, glare: 0.01 };
  assert.equal(preferCaptureFrame(clean, glare), true);
  assert.equal(assessQuality(glare), null);
  assert.equal(preferCaptureFrame(clean, { ...clean, sharpness: 100 }), true);
});

test("flat low-detail images fail quality even with usable luminance", () => {
  const flat = measureCaptureQuality(new Float32Array(64).fill(130), 8, 8);
  assert.equal(assessQuality(flat)?.reason, "too-blurry");
  const glared = measureCaptureQuality(new Float32Array([255, 255, 130, 129]), 2, 2);
  assert.equal(glared.glare, 0.5);
});

test("ROI clips both edges and the OCR strip follows the rendered guide", () => {
  const params = { sourceW: 400, sourceH: 600, elemW: 400, elemH: 600,
    guideX: 20, guideY: 100, guideW: 240, guideH: 400 };
  const padded = computeCaptureRoi({ ...params, pad: 0.18 })!;
  const guide = computeCaptureRoi({ ...params, pad: 0 })!;
  assert.equal(padded.sx, 0);
  assert.ok(Math.abs(padded.sw - 303.2) < 0.001);
  assert.ok(Math.abs(guideStripStart(padded, guide)! - (100 + 312 - 28) / 544) < 0.001);
  assert.equal(computeCaptureRoi({ ...params, pad: NaN }), null);
});

test("a cancelled burst does not sample or encode a stale frame", async () => {
  const controller = new AbortController();
  controller.abort();
  const neverUsed = {} as HTMLVideoElement;
  const outcome = await captureSharpestFrame(neverUsed, {} as HTMLCanvasElement, { signal: controller.signal });
  assert.equal(outcome.ok, false);
});
