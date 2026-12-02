import assert from "node:assert/strict";
import test from "node:test";
import { detectCardOutline, rectifyCardPixels, type CardOutline } from "@/lib/scanner/card-outline";

const guide = { left: 0.25, right: 0.75, top: 0.16, bottom: 0.84 };
const width = 150;
const height = 150;
function trapezoid() {
  const gray = new Float32Array(width * height).fill(38);
  for (let y = 24; y < 126; y++) {
    const left = Math.round(41 - (y - 24) * 0.065);
    const right = Math.round(109 + (y - 24) * 0.065);
    gray.fill(180, y * width + left, y * width + right);
  }
  return gray;
}

test("finds the four edges of a near-guide trapezoid", () => {
  const outline = detectCardOutline(trapezoid(), width, height, guide);
  assert.ok(outline);
  assert.ok(Math.abs(outline[0].x - 41 / width) < 0.035);
  assert.ok(Math.abs(outline[2].y - 126 / height) < 0.025);
  assert.ok(outline[0].x > outline[3].x);
});

test("withholds geometry for flat, truncated or unaligned frames", () => {
  assert.equal(detectCardOutline(new Float32Array(width * height), width, height, guide), null);
  const clipped = trapezoid();
  clipped.fill(38, 101 * width);
  assert.equal(detectCardOutline(clipped, width, height, guide), null);
  assert.equal(detectCardOutline(trapezoid(), width, height, { ...guide, bottom: 1.1 }), null);
});

test("corrected pixels retain orientation and the visible footer", () => {
  const source = new Uint8ClampedArray(100 * 100 * 4);
  for (let y = 0; y < 100; y++) {
    for (let x = 0; x < 100; x++) {
      const offset = (y * 100 + x) * 4;
      source[offset] = x;
      source[offset + 1] = y;
      source[offset + 2] = y > 76 && y < 86 ? 200 : 0;
    }
  }
  const output = new Uint8ClampedArray(60 * 80 * 4);
  const outline: CardOutline = [{ x: 0.2, y: 0.1 }, { x: 0.8, y: 0.12 }, { x: 0.88, y: 0.9 }, { x: 0.12, y: 0.89 }];
  assert.equal(rectifyCardPixels(source, 100, 100, outline, output, 60, 80), true);
  assert.equal(output[3], 255);
  assert.ok(output[1] < output[(79 * 60) * 4 + 1]);
  assert.ok(output.some((value, index) => index % 4 === 2 && value > 190));
});
