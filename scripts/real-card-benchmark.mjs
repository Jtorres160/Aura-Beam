import { parseArgs } from "node:util";
import { dirname, resolve } from "node:path";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    photos: { type: "string", default: "tests/real-cards" },
    output: { type: "string", default: "output/real-card-benchmark/baseline" },
    workers: { type: "string", default: "2" },
    baseline: { type: "string" },
    prior: { type: "string", default: "Cards" },
    "tuning-photo": { type: "string", multiple: true, default: [] },
    truth: { type: "string" },
    port: { type: "string", default: "4173" },
  },
});
const [command] = positionals;
const run = resolve(values.output);
const truth = resolve(values.truth ?? resolve(dirname(run), "ground-truth.json"));
if (command === "scan") {
  const workers = Number(values.workers);
  if (![1, 2].includes(workers)) throw new Error("Choose one or two scan workers.");
  const { runBatch } = await import("./real-card-benchmark/scan.mjs");
  await runBatch({
    source: resolve(values.photos), run, workers, priorSource: resolve(values.prior), tuningFiles: values["tuning-photo"],
  });
} else if (command === "review") {
  const { startReview } = await import("./real-card-benchmark/review.mjs");
  await startReview(run, Number(values.port), truth);
} else if (command === "score") {
  const { scoreRun } = await import("./real-card-benchmark/score.mjs");
  console.log(JSON.stringify(await scoreRun(run, truth, values.baseline && resolve(values.baseline)), null, 2));
} else {
  console.log("Usage: node scripts/real-card-benchmark.mjs scan|review|score [--photos <directory>] [--output <run-directory>]");
  process.exitCode = 1;
}
