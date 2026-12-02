import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import sharp from "sharp";

const extensions = new Set([".jpg", ".jpeg", ".png", ".heic", ".heif"]);
const fileLimit = 64 * 1024 * 1024;
const pixelLimit = 48_000_000;
export const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

export async function discoverPhotos(root) {
  const files = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) files.push(path);
    }
  }
  await walk(root);
  const photos = new Map();
  const unsupported = [];
  for (const path of files.sort()) {
    const display = relative(root, path);
    if (!extensions.has(extname(path).toLowerCase())) {
      unsupported.push({ file: display, reason: "Unsupported extension" });
      continue;
    }
    let id;
    let error;
    try {
      if ((await stat(path)).size > fileLimit) throw new Error("File exceeds the local 64 MiB decode limit.");
      id = digest(await readFile(path));
    } catch (err) {
      error = err instanceof Error ? err.message : "File could not be read.";
      id = digest(`unreadable:${display}`);
    }
    const existing = photos.get(id);
    if (existing) existing.files.push(display);
    else photos.set(id, { id, path, files: [display], error });
  }
  return { photos: [...photos.values()], unsupported };
}

/** Sharp decodes JPG/PNG and applies EXIF once. The fallback applies HEIF
 * container rotation/mirroring in libheif before returning primary pixels. */
export async function preparePhoto(photo) {
  if (photo.error) throw new Error(photo.error);
  const bytes = await readFile(photo.path);
  if (digest(bytes) !== photo.id) throw new Error("The original changed after discovery.");
  const options = { limitInputPixels: pixelLimit, failOn: "error" };
  const metadata = await sharp(bytes, options).metadata();
  if (!metadata.width || !metadata.height || metadata.width * metadata.height > pixelLimit) {
    throw new Error("Image dimensions exceed the local decode limit.");
  }
  if (!["jpeg", "png", "heif"].includes(metadata.format)) throw new Error("Unsupported image content.");
  const render = (source) => source.resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#fff" }).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
  let output;
  let decoder = "sharp";
  try {
    output = await render(sharp(bytes, options).autoOrient());
  } catch (error) {
    if (metadata.format !== "heif") throw error;
    const { default: decode } = await import("heic-decode");
    const primary = await decode({ buffer: bytes });
    if (primary.width * primary.height > pixelLimit) throw new Error("Decoded HEIC exceeds the pixel limit.");
    output = await render(sharp(Buffer.from(primary.data.buffer, primary.data.byteOffset, primary.data.byteLength), {
      raw: { width: primary.width, height: primary.height, channels: 4 },
    }));
    decoder = "libheif";
  }
  // Center-crop only for a provisional near-duplicate signature. Recognition
  // and the preview both use the entire orientation-corrected photograph.
  const thumbnail = await sharp(output.data).resize(15, 15, { fit: "cover" }).extract({
    left: 3, top: 3, width: 9, height: 8,
  }).greyscale().raw().toBuffer();
  let hash = 0n;
  for (let i = 0; i < thumbnail.length; i++) {
    if (i % 9 === 8) continue;
    hash = (hash << 1n) | (thumbnail[i] > thumbnail[i + 1] ? 1n : 0n);
  }
  return {
    jpeg: output.data,
    metadata: {
      decoder, format: metadata.format, orientation: metadata.orientation ?? null,
      sourceWidth: metadata.width, sourceHeight: metadata.height,
      displayWidth: output.info.width, displayHeight: output.info.height, hash: hash.toString(16).padStart(16, "0"),
    },
  };
}
