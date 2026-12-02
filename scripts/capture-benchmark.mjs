import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import sharp from "sharp";
import { ANALYSIS_DIM, assessQuality, measureCaptureQuality, preferCaptureFrame } from "@/lib/scanner/capture";
import { readScanInput } from "@/lib/scanner/scan-input";

const directory = resolve(process.argv[2] ?? "scratch/cards-jpg");
const corpus = JSON.parse(await readFile(new URL("../docs/scanner-v2/capture-corpus.json", import.meta.url), "utf8"));
const counts = new Map();
const frames = [];
const parseSamples = [];
const motionKernel = Array.from({ length: 81 }, (_, index) => Math.floor(index / 9) === 4 ? 1 : 0);

function rectangle(width, height, x, y, rgba) {
  return {
    input: rgba,
    raw: { width, height, channels: 4 },
    left: x,
    top: y,
  };
}

for (const { file, game, guide } of corpus.entries) {
  if (file !== basename(file)) throw new Error("Expected a bare image filename");
  const source = await sharp(resolve(directory, file)).autoOrient().toBuffer({ resolveWithObject: true });
  const { width, height } = source.info;
  const [x1, y1, x2, y2] = guide;
  const card = sharp(source.data).extract({
    left: Math.round(width * x1), top: Math.round(height * y1),
    width: Math.round(width * x2) - Math.round(width * x1),
    height: Math.round(height * y2) - Math.round(height * y1),
  });
  const { data: upload } = await card.clone().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
  const request = new Request("http://localhost", {
    method: "POST", body: JSON.stringify({ image: `data:image/jpeg;base64,${upload.toString("base64")}`, game, stripTop: 0.7 }),
  });
  const started = performance.now();
  const parsed = await readScanInput(request);
  parseSamples.push(performance.now() - started);
  if (!parsed.ok) throw new Error(`${file}: ${parsed.message}`);

  const { data, info } = await card.resize({ width: ANALYSIS_DIM, height: ANALYSIS_DIM, fit: "inside" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const input = () => sharp(data, { raw: info });
  const glareWidth = Math.floor(info.width * 0.4);
  const glareHeight = Math.floor(info.height * 0.4);
  const coverHeight = Math.floor(info.height * 0.22);
  const cases = {
    native: input(),
    mildBlur: input().blur(1.2),
    severeBlur: input().blur(6),
    motionBlur: input().convolve({ width: 9, height: 9, kernel: motionKernel, scale: 9 }),
    dark: input().modulate({ brightness: 0.17 }),
    glared: input().composite([rectangle(glareWidth, glareHeight, Math.floor(info.width * 0.3), 10, Buffer.alloc(glareWidth * glareHeight * 4, 255))]),
    covered: input().composite([rectangle(info.width, coverHeight, 0, info.height - coverHeight, Buffer.alloc(info.width * coverHeight * 4, 7).map((value, i) => i % 4 === 3 ? 255 : value))]),
  };

  const scored = {};
  for (const [name, variant] of Object.entries(cases)) {
    const rgb = await variant.removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const gray = new Float32Array(info.width * info.height);
    for (let i = 0, p = 0; i < gray.length; i++, p += rgb.info.channels) {
      gray[i] = 0.299 * rgb.data[p] + 0.587 * rgb.data[p + 1] + 0.114 * rgb.data[p + 2];
    }
    const metrics = measureCaptureQuality(gray, info.width, info.height);
    scored[name] = metrics;
    const key = `${game}/${name}`;
    const row = counts.get(key) ?? { game, condition: name, usable: 0, tested: 0 };
    row.tested++;
    if (!assessQuality(metrics)) row.usable++;
    counts.set(key, row);
  }
  frames.push({ game, scored });
}

function choose(burst, prefer) {
  return burst.reduce((best, next) => prefer(next.metrics, best.metrics) ? next : best);
}

const comparison = [];
for (const [label, conditions] of Object.entries({
  mixed: ["dark", "mildBlur", "severeBlur", "glared", "native"],
  glare: ["glared", "native"],
  occlusion: ["covered", "native"],
  severeOnly: ["severeBlur"],
})) {
  for (const game of ["MTG", "POKEMON", "YUGIOH", "all"]) {
    const samples = frames.filter((frame) => game === "all" || game === frame.game);
    const row = { burst: label, game, n: samples.length, oldUsable: 0, newUsable: 0, oldNative: 0, newNative: 0 };
    for (const { scored } of samples) {
      const burst = conditions.map((name) => ({ name, metrics: scored[name] }));
      const old = choose(burst, (next, best) => next.sharpness > best.sharpness);
      const current = choose(burst, preferCaptureFrame);
      if (!assessQuality(old.metrics)) row.oldUsable++;
      if (!assessQuality(current.metrics)) row.newUsable++;
      if (old.name === "native" && !assessQuality(old.metrics)) row.oldNative++;
      if (current.name === "native" && !assessQuality(current.metrics)) row.newNative++;
    }
    comparison.push(row);
  }
}

const percentile = (times, p) => times.toSorted((a, b) => a - b)[Math.ceil(times.length * p) - 1].toFixed(2);
console.table([...counts.values()]);
console.table(comparison);
console.log(`Input validation median ${percentile(parseSamples, 0.5)} ms, p95 ${percentile(parseSamples, 0.95)} ms, n=${parseSamples.length}`);
