// Offline scoring is the default. --live explicitly sends the selected local
// card photos through Aura's configured vision model and calls public catalogs.
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { performance } from "node:perf_hooks";

const args = process.argv.slice(2);
const live = args.includes("--live");
const directory = resolve(args.find((arg) => arg.startsWith("--images="))?.slice(9) ?? "scratch/cards-jpg");
const output = resolve(args.find((arg) => arg.startsWith("--rows="))?.slice(7) ?? "scratch/release-benchmark.jsonl");
const selection = args.find((arg) => arg.startsWith("--only="))?.slice(7).split(",").map(Number);
const manifest = args.find((arg) => arg.startsWith("--manifest="))?.slice(11);
const corpus = JSON.parse(await readFile(manifest ?? new URL("../docs/scanner-v2/release-corpus.json", import.meta.url), "utf8"));
const entries = corpus.ranges.flatMap(([start, end, game, name]) => Array.from({ length: end - start + 1 }, (_, i) => {
  const id = start + i;
  return {
    id, game, name,
    file: `IMG_${String(id).padStart(4, "0")}.jpg`,
    printing: corpus.printings[id],
    blur: Object.entries(corpus.blur).find(([, ids]) => ids.includes(id))?.[0] ?? "ungraded",
  };
}));
for (const { id, file, blur } of corpus.negatives ?? []) {
  if (!file || file !== basename(file) || entries.some((entry) => entry.id === id)) throw new Error("Invalid negative fixture.");
  entries.push({ id, file, blur: blur ?? "ungraded", negative: true });
}

if (live) {
  if (!process.env.OPENAI_API_KEY) throw new Error("Set a benchmark OpenAI credential for --live.");
  // Avoid all DB-dependent paths regardless of the caller's env file.
  process.env.CATALOG_LOCAL_ENABLED = "0";
  process.env.RECOGNITION_MEMORY_SERVE = "0";
  process.env.RECOGNITION_MEMORY_SHADOW = "0";
  process.env.FINGERPRINT_SHADOW_ENABLED = "0";
  const [{ default: sharp }, extract, evidenceLib, { fetchAllPrintings }, { scorer },
    { gateDecision }, { hasPrintingConflict, rankReviewCandidates, verifyScanDecision }, { normalizeGame }] = await Promise.all([
    import("sharp"), import("@/lib/scanner/extract"), import("@/lib/scanner/evidence"),
    import("@/lib/scanner/candidates"), import("@/lib/scanner/score"), import("@/lib/scanner/decision"),
    import("@/lib/scanner/verify-decision"), import("@/lib/search/identity"),
  ]);
  const summarize = (decision) => {
    const pick = decision.printing;
    const candidateOrder = decision.action === "accept" ? [pick] : decision.candidates ?? [];
    return {
      action: decision.action,
      accepted: decision.action === "accept" ? pick?.name : undefined,
      printing: decision.action === "accept" ? pick?.externalId : undefined,
      top: candidateOrder.slice(0, 3).map((p) => p.name),
      topPrinting: candidateOrder.slice(0, 3).map((p) => p.externalId),
    };
  };
  const guided = JSON.parse(await readFile(new URL("../docs/scanner-v2/capture-corpus.json", import.meta.url), "utf8"));
  await writeFile(output, "", { flag: "wx" });
  for (const entry of entries) {
    if (selection && !selection.includes(entry.id)) continue;
    const source = await sharp(resolve(directory, entry.file)).autoOrient().jpeg().toBuffer({ resolveWithObject: true });
    const { width, height } = source.info;
    // Use the checked guide where present. For the other photos leave enough
    // around the card to retain natural framing and the original collector strip.
    const guide = guided.entries.find((p) => p.file === entry.file)?.guide;
    const left = Math.floor(width * (guide ? Math.max(0, guide[0] - 0.08) : 0));
    const top = Math.floor(height * (guide ? Math.max(0, guide[1] - 0.08) : 0));
    const right = Math.ceil(width * (guide ? Math.min(1, guide[2] + 0.08) : 1));
    const bottom = Math.ceil(height * (guide ? Math.min(1, guide[3] + 0.08) : 1));
    const jpeg = await sharp(source.data).extract({ left, top, width: right - left, height: bottom - top })
      .resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
    const image = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
    const stripTop = guide ? Math.max(0.5, Math.min(0.95, ((guide[3] - (guide[3] - guide[1]) * 0.22) * height - top) / (bottom - top))) : 0.62;
    const clock = performance.now();
    let result;
    try {
      const full = extract.extractCardFields(image);
      const stripRead = extract.extractBottomStrip(image, stripTop);
      const ocr = await full;
      const strip = await stripRead;
      if (!ocr.ok) {
        result = { status: ocr.status === 404 ? "retake" : "ocr-unavailable", milliseconds: performance.now() - clock };
        if (ocr.status === 401 || ocr.status === 403 || ocr.status === 429) throw new Error("Benchmark credential, quota, or budget needs attention.");
      } else {
        const { cardName, aiGame, manaCost, typeLine, powerToughness } = ocr.fields;
        const game = normalizeGame(aiGame);
        const resolved = game === "YUGIOH" ? ocr.fields : evidenceLib.reconcileSetCn(ocr.fields, strip);
        const reading = evidenceLib.reading;
        const evidence = {
          identity: { name: reading(cardName, 0.85, "ocr-full") },
          printing: {
            setCode: resolved.setCodeReading ?? (resolved.setCode ? reading(resolved.setCode, 0.5, "ocr-full") : undefined),
            collectorNumber: resolved.collectorNumberReading ?? (resolved.collectorNumber ? reading(resolved.collectorNumber, 0.5, "ocr-full") : undefined),
            rarity: game === "YUGIOH" ? undefined : strip.rarity,
          },
        };
        const options = await fetchAllPrintings(cardName, game ?? aiGame, resolved.setCode, resolved.collectorNumber, manaCost, typeLine, powerToughness);
        const scored = await scorer.score({
          cardName, printings: options.printings, fallbackCard: options.fallbackCard,
          fallbackMethod: options.fallbackMethod, evidence, scannedImageUrl: image, learningRule: null,
        });
        const before = gateDecision(scored.decision, false, scored);
        const conflict = hasPrintingConflict(game ?? "", ocr.fields, strip);
        const after = rankReviewCandidates(verifyScanDecision(before, {
          name: cardName, collectorNumber: resolved.collectorNumber,
          conflict,
        }, options.printings), { setCode: resolved.setCode, collectorNumber: resolved.collectorNumber, conflict });
        result = {
          status: options.status === "provider_unavailable" ? options.status : "scored",
          game, readName: cardName,
          before: summarize(before), after: summarize(after),
          milliseconds: performance.now() - clock,
        };
      }
    } catch (error) {
      if (result?.status === "ocr-unavailable") {
        await appendFile(output, JSON.stringify({ id: entry.id, ...result }) + "\n");
        throw error;
      }
      result = { status: "pipeline-error", milliseconds: performance.now() - clock };
    }
    await appendFile(output, JSON.stringify({ id: entry.id, ...result }) + "\n");
  }
}

const rows = new Map((await readFile(output, "utf8")).trim().split(/\r?\n/).filter(Boolean)
  .map((line) => { const row = JSON.parse(line); return [row.id, row]; }));
const nameKey = (value) => (value ?? "").normalize("NFKD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const percentile = (xs, p) => xs.length ? Math.round(xs.toSorted((a, b) => a - b)[Math.ceil(xs.length * p) - 1]) : null;
function report(label, cases) {
  const timed = cases.map(([, row]) => row.milliseconds);
  const positives = cases.filter(([entry]) => !entry.negative);
  const negatives = cases.filter(([entry]) => entry.negative);
  const printingCases = positives.filter(([entry]) => entry.printing);
  const metrics = Object.fromEntries(["before", "after"].map((arm) => {
    const accepted = positives.filter(([, row]) => row[arm]?.action === "accept");
    const correct = accepted.filter(([entry, row]) => row.game === entry.game && nameKey(row[arm].accepted) === nameKey(entry.name));
    return [arm, {
      exactIdentity: correct.length, accepted: accepted.length, wrongAcceptedIdentity: accepted.length - correct.length,
      top3Identity: positives.filter(([entry, row]) => row.game === entry.game && row[arm]?.top.some((name) => nameKey(name) === nameKey(entry.name))).length,
      exactPrinting: printingCases.filter(([entry, row]) => row[arm]?.printing === entry.printing).length,
      wrongAcceptedPrinting: printingCases.filter(([entry, row]) => row[arm]?.printing && row[arm].printing !== entry.printing).length,
      top3Printing: printingCases.filter(([entry, row]) => row[arm]?.topPrinting.includes(entry.printing)).length,
      review: cases.filter(([, row]) => row[arm]?.action === "disambiguate").length,
      retake: cases.filter(([, row]) => row.status === "retake" || (row.status === "scored" && row[arm]?.action === "not-found")).length,
      falsePositiveRate: negatives.length
        ? negatives.filter(([, row]) => row[arm]?.action === "accept").length / negatives.length : null,
    }];
  }));
  return {
    label, attempted: cases.length, positives: positives.length, negatives: negatives.length,
    gameCorrect: positives.filter(([entry, row]) => row.game === entry.game).length,
    printingLabeled: printingCases.length, p50ms: percentile(timed, 0.5), p95ms: percentile(timed, 0.95),
    infrastructureFailures: cases.filter(([, row]) => !["scored", "retake"].includes(row.status)).length,
    ...metrics,
  };
}
const paired = entries.flatMap((entry) => rows.has(entry.id) ? [[entry, rows.get(entry.id)]] : []);
console.log(JSON.stringify({
  manifestCount: entries.length, measured: paired.length,
  results: ["all", ...new Set(entries.map((e) => e.game).filter(Boolean)), ...new Set(entries.map((e) => e.blur))].map((label) =>
    report(label, paired.filter(([entry]) => label === "all" || entry.game === label || entry.blur === label))),
}, null, 2));
