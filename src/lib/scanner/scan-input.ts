import sharp from "sharp";
import { normalizeGame } from "@/lib/search/identity";
import type { GameId } from "./evidence";

// JSON overhead and base64 encoding are included in this limit.
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 12_000_000;
const MAX_IMAGE_EDGE = 8192;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

type ValidScanInput = { imageUrl: string; game?: GameId; isAutoScan: boolean; stripTop?: number };
type ScanInputResult = { ok: true; input: ValidScanInput } | { ok: false; status: 400 | 413; message: string };

const invalid = (message: string): ScanInputResult => ({ ok: false, status: 400, message });
const tooLarge: ScanInputResult = {
  ok: false,
  status: 413,
  message: "This image is too large. Take a new picture and try again.",
};

function supportedImageFormat(bytes: Buffer): "jpeg" | "png" | "webp" | undefined {
  // Restrict which native decoders receive caller-controlled image data.
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return "png";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
}

/** Bound memory even when Content-Length is missing or understated. */
export async function readScanInput(request: Request): Promise<ScanInputResult> {
  if (!request.body) return invalid("No image provided from scanner.");
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
    void request.body.cancel().catch(() => {});
    return tooLarge;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let parsed: unknown;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return tooLarge;
      }
      chunks.push(value);
    }
    parsed = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  } catch {
    return invalid("Invalid scan request.");
  } finally {
    reader.releaseLock();
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return invalid("Invalid scan request.");
  const { image, game, isAutoScan, stripTop } = parsed as Record<string, unknown>;
  const normalizedGame = typeof game === "string" && game.length <= 64 ? normalizeGame(game) : null;
  if (game !== undefined && game !== null && game !== "All" && game !== "" && !normalizedGame) {
    return invalid("Unsupported game. Choose a game or select All.");
  }
  if (isAutoScan !== undefined && typeof isAutoScan !== "boolean") return invalid("Invalid scan mode.");
  if (stripTop !== undefined && (typeof stripTop !== "number" || !(stripTop >= 0.5 && stripTop <= 0.95))) {
    return invalid("Invalid card guide data.");
  }
  if (typeof image !== "string" || !image) return invalid("No image provided from scanner.");

  const prefix = /^data:image\/(jpeg|png|webp);base64,/.exec(image);
  const encoded = prefix ? image.slice(prefix[0].length) : image;
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
    return invalid("Use a JPEG, PNG, or WebP card image.");
  }
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > MAX_IMAGE_BYTES) return tooLarge;
  const mime = supportedImageFormat(bytes);
  if (!mime || (prefix && prefix[1] !== mime)) return invalid("Use a still JPEG, PNG, or WebP card image.");

  try {
    const { format, width, height, pages } = await sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
    if (width && height && (width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE || width * height > MAX_IMAGE_PIXELS)) {
      return tooLarge;
    }
    if (format !== mime || !width || !height || (pages ?? 1) > 1) {
      return invalid("Use a still JPEG, PNG, or WebP card image.");
    }

    return {
      ok: true,
      input: { imageUrl: `data:image/${mime};base64,${encoded}`, game: normalizedGame ?? undefined, isAutoScan: isAutoScan ?? false, stripTop },
    };
  } catch {
    return invalid("Could not read this image. Take a new picture and try again.");
  }
}
