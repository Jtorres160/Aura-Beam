import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { discoverPhotos, preparePhoto } from "./photos.mjs";
import { previewPath, readJson, rowPath, writeJson } from "./store.mjs";
import { createScanLab } from "./lab.mjs";

const GAME_LIST = new Set(["MTG", "POKEMON", "YUGIOH"]);

function reference(card, accepted = false) {
  const game = GAME_LIST.has(card.game) ? card.game : null;
  const knownPrinting = game === "YUGIOH" ? null : card.externalId ?? null;
  return {
    game, name: card.name, candidateId: card.externalId ?? null, printingId: knownPrinting,
    set: game === "YUGIOH" ? null : card.setName ?? card.set ?? null,
    setCode: game === "YUGIOH" ? null : card.setCode ?? null,
    collectorNumber: game === "YUGIOH" ? null : card.collectorNumber ?? null,
    artwork: card.imageUrl ?? card.thumbnailUrl ?? null, accepted,
  };
}

export function normalizeScan({ body, elapsed, httpStatus, row }) {
  const telemetry = row?.ocrText ? JSON.parse(row.ocrText) : null;
  const data = body.success && body.data;
  const accepted = data ? reference({
    ...data, externalId: row?.externalId, setCode: row?.setCode,
    collectorNumber: data.collectorNumber ?? row?.collectorNumber,
  }, true) : null;
  const candidates = accepted ? [accepted] :
    (body.requiresDisambiguation && Array.isArray(body.candidates) ? body.candidates.slice(0, 3).map((card) => reference(card)) : []);
  const candidate = accepted ?? candidates[0] ?? null;
  const game = candidate?.game ?? (GAME_LIST.has(telemetry?.game) ? telemetry.game : null);
  return {
    status: accepted ? "accepted" : candidates.length ? "review" : httpStatus === 404 ? "retake" : "error",
    detectedGame: game,
    predicted: candidate,
    observedName: telemetry?.evidence?.identity?.name?.value ?? body.cardName ?? null,
    topThree: candidates,
    manualConfirmation: candidates.length > 0 && !accepted,
    latencyMs: elapsed, processingMs: row?.processingTime ?? null,
    stage: body.stage ?? telemetry?.failureStage ?? null, httpStatus,
    message: body.success ? null : body.message ?? "Scanner returned no result.",
    evidence: {
      readings: telemetry?.evidence ?? null,
      signals: telemetry?.evidenceSignals ?? [],
      decision: telemetry?.decision ?? null,
      providerSources: telemetry?.candidateSources ?? [],
      timings: telemetry?.timings ?? null,
    },
  };
}

export async function runBatch({ source, run, workers, priorSource, tuningFiles = [] }) {
  const { photos, unsupported } = await discoverPhotos(source);
  if (photos.length === 0) throw new Error(`No supported photos were found in ${source}.`);
  await mkdir(join(run, "previews"), { recursive: true });
  const inventoryPath = join(run, "inventory.json");
  const previous = await readJson(inventoryPath, null);
  if (previous && previous.source !== source) throw new Error("This run directory belongs to a different photo drop.");
  const completedPrior = priorSource && await discoverPhotos(priorSource).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  const priorIds = new Set(completedPrior ? completedPrior.photos.map((photo) => photo.id) : []);
  const tuningIds = new Set(previous?.photos.filter((photo) => photo.tuning).map((photo) => photo.id));
  for (const name of tuningFiles) {
    const normalized = name.replaceAll("\\", "/").toLowerCase();
    const matches = photos.filter(({ files, id }) => id === normalized || files.some((file) => {
      const path = file.replaceAll("\\", "/").toLowerCase();
      return path === normalized || path.split("/").at(-1) === normalized;
    }));
    if (!matches.length) throw new Error(`Tuning photo not found: ${name}`);
    for (const match of matches) tuningIds.add(match.id);
  }
  const pending = [];
  for (const photo of photos) if (!await readJson(rowPath(run, photo.id), null)) pending.push(photo);
  const activeBuild = await readFile(join(".next", "BUILD_ID"), "utf8").then((id) => id.trim(), () => null);
  if (pending.length) {
    if (!activeBuild) throw new Error("Build Aura before scanning photos.");
    if (previous?.buildId && previous.buildId !== activeBuild) {
      throw new Error("Resume this run with its original build or give the current build a new output directory.");
    }
    if (!process.env.OPENAI_API_KEY) throw new Error("Supply Aura’s vision credential with --env-file or the environment.");
  }
  await writeJson(inventoryPath, {
    version: 1, source, buildId: previous?.buildId ?? activeBuild,
    photos: photos.map(({ id, files }) => ({ id, files, prior: priorIds.has(id), tuning: tuningIds.has(id) })),
    unsupported,
  });
  console.log(`${photos.reduce((total, photo) => total + photo.files.length, 0)} supported files, ${photos.length} unique originals, ${pending.length} pending.`);
  if (!pending.length) return;

  const lab = await createScanLab();
  let cursor = 0;
  let count = 0;
  let stopping = false;
  const stop = () => { stopping = true; };
  process.once("SIGINT", stop);
  try {
    await Promise.all(Array.from({ length: workers }, async () => {
      let session;
      let usage = 0;
      while (!stopping && cursor < pending.length) {
        const photo = pending[cursor++];
        let image;
        let result;
        try {
          image = await preparePhoto(photo);
          await writeFile(previewPath(run, photo.id), image.jpeg);
        } catch (error) {
          result = { status: "unreadable", message: error.message, topThree: [] };
        }
        if (image && !result) {
          if (!session || usage >= 75) { session = await lab.newSession(); usage = 0; }
          try {
            const upload = `data:image/jpeg;base64,${image.jpeg.toString("base64")}`;
            for (let attempt = 0; attempt < 3; attempt++) {
              // Still photos lack a live guide. Preserve a generous collector band.
              const raw = await session.scan(upload, 0.62);
              if (raw.retrySeconds) {
                if (raw.retrySeconds > 75 || attempt === 2) {
                  result = { status: "error", stage: "rate-limit", message: "Local scanner limit reached.", topThree: [] };
                  break;
                }
                await delay(raw.retrySeconds * 1000 + 200);
                continue;
              }
              usage++;
              result = normalizeScan(raw);
              if (raw.httpStatus === 429) await delay(10_000);
              break;
            }
          } catch (error) {
            result = { status: "error", stage: "transport", message: error instanceof Error ? error.message : "Request failed.", topThree: [] };
          }
        }
        await writeJson(rowPath(run, photo.id), { id: photo.id, photo: image?.metadata ?? null, ...result });
        console.log(`[${++count}/${pending.length}] ${photo.files[0]}: ${result.status}${result.detectedGame ? " " + result.detectedGame : ""}`);
        await delay(600);
      }
    }));
  } finally {
    process.off("SIGINT", stop);
    await lab.close();
  }
}
