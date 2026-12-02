import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { readScanInput } from "@/lib/scanner/scan-input";

const image = await sharp({ create: { width: 96, height: 120, channels: 3, background: "tan" } }).jpeg().toBuffer();
const base64 = image.toString("base64");
const request = (body: unknown) => new Request("http://localhost", { method: "POST", body: JSON.stringify(body) });

test("accepts camera JPEGs and legacy bare base64 with normalized metadata", async () => {
  const expected = `data:image/jpeg;base64,${base64}`;
  const result = await readScanInput(request({ image: expected, game: "Pokémon", isAutoScan: true, stripTop: 0.7 }));
  assert.deepEqual(result, { ok: true, input: { imageUrl: expected, game: "POKEMON", isAutoScan: true, stripTop: 0.7 } });
  const legacy = await readScanInput(request({ image: base64 }));
  assert.ok(legacy.ok);
  assert.equal(legacy.input.imageUrl, expected);
  assert.equal(legacy.input.isAutoScan, false);
});

test("rejects malformed requests and unsupported media before recognition", async () => {
  for (const value of [
    null,
    [],
    { image: false },
    { image: "aGVsbG8=" },
    { image: `data:image/png;base64,${base64}` },
    { image: base64, game: "constructor" },
    { image: base64, stripTop: -0.4 },
    { image: base64, isAutoScan: "false" },
  ]) {
    const result = await readScanInput(request(value));
    assert.ok(!result.ok);
    assert.equal(result.status, 400);
  }
  const brokenJson = await readScanInput(new Request("http://localhost", { method: "POST", body: "{" }));
  assert.ok(!brokenJson.ok);
  assert.equal(brokenJson.status, 400);
});

test("rejects streams over the body cap even without Content-Length", async () => {
  let sent = 0;
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      sent++;
      controller.enqueue(new Uint8Array(1024 * 1024));
    },
    cancel() { cancelled = true; },
  });
  const result = await readScanInput(new Request("http://localhost", {
    method: "POST", body, duplex: "half",
  } as RequestInit & { duplex: "half" }));
  assert.ok(!result.ok);
  assert.equal(result.status, 413);
  assert.ok(cancelled);
  assert.ok(sent < 7);
});

test("rejects a valid image with over-limit dimensions", async () => {
  const wide = await sharp({ create: { width: 8193, height: 16, channels: 3, background: "tan" } }).jpeg().toBuffer();
  const result = await readScanInput(request({ image: wide.toString("base64") }));
  assert.ok(!result.ok);
  assert.equal(result.status, 413);
});
