import { join } from "node:path";
import { readJson, rowPath } from "./store.mjs";
import { normalizeName } from "./truth.mjs";

const metric = (correct, total) => ({ correct, total, rate: total ? correct / total : null });
const percentile = (values, fraction) =>
  values.length ? values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1] : null;
const numberKey = (value) => (value ?? "").split("/")[0].trim().toLowerCase().replace(/^0+(?=\d)/, "");
const identity = (label) => `${label.game}/${normalizeName(label.name)}`;
const identityMatches = (card, label) => Boolean(card?.name && identity(card) === identity(label));

function exactMatches(card, label) {
  if (!identityMatches(card, label)) return false;
  const truth = label.printing;
  if (truth.id && card.printingId) return truth.id === card.printingId;
  const setsMatch = truth.setCode && card.setCode
    ? normalizeName(truth.setCode) === normalizeName(card.setCode)
    : Boolean(truth.set && card.set && normalizeName(truth.set) === normalizeName(card.set));
  return setsMatch && Boolean(numberKey(truth.collectorNumber)) && numberKey(truth.collectorNumber) === numberKey(card.collectorNumber);
}

function evaluate(entries) {
  const labels = entries.filter(({ label }) => label);
  const cards = labels.filter(({ label }) => label.status === "card");
  const printings = cards.filter(({ label }) => label.printing);
  const negatives = labels.filter(({ label }) => label.status === "negative");
  const answeredNegatives = negatives.filter(({ scan }) => ["accepted", "review", "retake"].includes(scan?.status));
  const accepts = cards.filter(({ scan }) => scan?.status === "accepted");
  const identityCorrect = ({ scan, label }) => identityMatches(scan?.predicted, label);
  const topThreeCorrect = ({ scan, label }) => scan?.topThree?.some((card) => identityMatches(card, label));
  const latency = entries.map(({ scan }) => scan?.latencyMs).filter(Number.isFinite);
  return {
    uniquePhotos: entries.length, reviewed: labels.length,
    cards: cards.length, exactPrintingLabels: printings.length, negatives: negatives.length, answeredNegatives: answeredNegatives.length,
    unreadableLabels: labels.filter(({ label }) => label.status === "unreadable").length,
    identity: metric(cards.filter(identityCorrect).length, cards.length),
    acceptedIdentity: metric(accepts.filter(identityCorrect).length, accepts.length),
    identityTopThree: metric(cards.filter(topThreeCorrect).length, cards.length),
    printing: metric(printings.filter(({ scan, label }) => exactMatches(scan?.predicted, label)).length, printings.length),
    printingTopThree: metric(printings.filter(({ scan, label }) => scan?.topThree?.some((card) => exactMatches(card, label))).length, printings.length),
    falsePositive: metric(answeredNegatives.filter(({ scan }) => scan.status === "accepted").length, answeredNegatives.length),
    falseSuggestion: metric(answeredNegatives.filter(({ scan }) => scan.status === "review").length, answeredNegatives.length),
    identityFailure: metric(cards.filter((entry) => !identityCorrect(entry)).length, cards.length),
    scanFailure: metric(cards.filter(({ scan }) => ["error", "unreadable", "retake"].includes(scan?.status) || !scan).length, cards.length),
    latencyMs: { samples: latency.length, median: percentile(latency, 0.5), p95: percentile(latency, 0.95) },
  };
}

export function summarize(entries) {
  const by = (value) => Object.fromEntries([...new Set(entries.map(value).filter(Boolean))].map((key) => [
    key, evaluate(entries.filter((entry) => value(entry) === key)),
  ]));
  const scanned = entries.filter(({ scan }) => scan);
  return {
    ...evaluate(entries),
    byGame: by(({ label }) => label?.game),
    byBlur: by(({ label }) => label?.blur),
    byLighting: by(({ label }) => label?.lighting),
    operation: {
      outcomes: Object.fromEntries([...new Set(entries.map((entry) => entry.scan?.status ?? "pending"))].map((status) => [
        status, entries.filter((entry) => (entry.scan?.status ?? "pending") === status).length,
      ])),
      detectedGames: Object.fromEntries([...new Set(scanned.map(({ scan }) => scan.detectedGame ?? "unknown"))].map((game) => [
        game, scanned.filter(({ scan }) => (scan.detectedGame ?? "unknown") === game).length,
      ])),
    },
  };
}

function evaluationKeys(entry) {
  const label = entry.label;
  if (!label) return [];
  const keys = label.group ? ["group/" + label.group.toLowerCase()] : [];
  // Protect against accidentally putting alternate shots of the same card in
  // both splits even when the reviewer has not named a physical-card group.
  if (label.status === "card") keys.push("identity/" + identity(label));
  return keys;
}

export function compareHoldout(entries, baseline) {
  const all = [...entries, ...baseline];
  const tuningKeys = new Set(all.filter(({ label }) => label?.split === "tune").flatMap(evaluationKeys));
  const heldOut = entries.filter(({ label }) => label?.split === "holdout" && label.status !== "unreadable");
  const overlap = heldOut.filter((entry) => evaluationKeys(entry).some((key) => tuningKeys.has(key)));
  if (overlap.length) throw new Error(`${overlap.length} held-out photos share a card or group with tuning. Fix the split before comparing.`);
  const baselineById = new Map(baseline.map((entry) => [entry.id, entry]));
  const seen = all.filter(({ prior, tuning }) => prior || tuning);
  const seenIds = new Set(seen.map(({ id }) => id));
  const seenKeys = new Set(seen.flatMap(evaluationKeys));
  const previouslySeen = heldOut.filter((entry) => seenIds.has(entry.id) || evaluationKeys(entry).some((key) => seenKeys.has(key)));
  const excluded = new Set(previouslySeen.map(({ id }) => id));
  const paired = heldOut.filter((entry) => !excluded.has(entry.id) && entry.scan && baselineById.get(entry.id)?.scan);
  return {
    declared: heldOut.length, previouslySeen: previouslySeen.length, paired: paired.length,
    missingPair: heldOut.length - previouslySeen.length - paired.length,
    baseline: paired.length ? summarize(paired.map((entry) => ({ ...entry, scan: baselineById.get(entry.id).scan }))) : null,
    current: paired.length ? summarize(paired) : null,
  };
}

async function readRun(run, labels) {
  const inventory = await readJson(join(run, "inventory.json"), null);
  if (!inventory) throw new Error(`No scan inventory found in ${run}.`);
  const entries = await Promise.all(inventory.photos.map(async (entry) => ({
    ...entry, label: labels[entry.id]?.source === "collector" ? labels[entry.id] : null,
    scan: await readJson(rowPath(run, entry.id), null),
  })));
  return { entries, unsupported: inventory.unsupported, buildId: inventory.buildId ?? null };
}

export async function scoreRun(run, truthPath, baselinePath) {
  const truth = await readJson(truthPath, { labels: {} });
  const current = await readRun(run, truth.labels);
  const baseline = baselinePath ? await readRun(baselinePath, truth.labels) : null;
  return {
    ...summarize(current.entries),
    buildId: current.buildId,
    duplicateFiles: current.entries.reduce((count, entry) => count + entry.files.length - 1, 0),
    unsupportedFiles: current.unsupported.length,
    comparison: baseline ? compareHoldout(current.entries, baseline.entries) : null,
  };
}
