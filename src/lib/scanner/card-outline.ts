export interface Point { x: number; y: number }
export interface GuideBounds { left: number; top: number; right: number; bottom: number }
export type CardOutline = readonly [Point, Point, Point, Point];

interface Edge { center: number; slope: number; anchor: number }
const EDGE_SAMPLES = 13;
const EDGE_CONTRAST = 14;

function findEdge(
  gray: Float32Array, width: number, height: number, guide: GuideBounds, side: "left" | "right" | "top" | "bottom",
): Edge | null {
  const vertical = side === "left" || side === "right";
  const perpendicularExtent = vertical ? width : height;
  const lower = vertical ? guide.top * height : guide.left * width;
  const upper = vertical ? guide.bottom * height : guide.right * width;
  const span = upper - lower;
  const anchor = (lower + upper) / 2;
  const expected = guide[side] * perpendicularExtent;
  const radius = Math.max(4, perpendicularExtent * 0.12);
  let best: Edge | null = null;
  let bestScore = 0;
  const index = (perpendicular: number, along: number) =>
    vertical ? along * width + perpendicular : perpendicular * width + along;

  for (let offset = -radius; offset <= radius; offset += 2) {
    const center = expected + offset;
    for (let angle = -4; angle <= 4; angle++) {
      const slope = angle * 0.065;
      let support = 0;
      let contrast = 0;
      for (let i = 0; i < EDGE_SAMPLES; i++) {
        const along = Math.round(lower + span * (0.16 + i * 0.68 / (EDGE_SAMPLES - 1)));
        const across = Math.round(center + slope * (along - anchor));
        if (across < 3 || across >= perpendicularExtent - 3) continue;
        const delta = Math.abs(gray[index(across + 2, along)] - gray[index(across - 2, along)]);
        if (delta >= EDGE_CONTRAST) support++;
        contrast += Math.min(delta, 65);
      }
      if (support < 10) continue;
      const score = contrast + support * 13 - Math.abs(offset) * 3;
      if (score > bestScore) {
        best = { center, slope, anchor };
        bestScore = score;
      }
    }
  }
  return best;
}

function corner(vertical: Edge, horizontal: Edge): Point {
  const a = vertical.center - vertical.slope * vertical.anchor;
  const b = horizontal.center - horizontal.slope * horizontal.anchor;
  const x = (a + vertical.slope * b) / (1 - vertical.slope * horizontal.slope);
  return { x, y: b + horizontal.slope * x };
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Find four sustained border edges close to the displayed guide. Coordinates
 * are normalized to the sampled ROI. Low-support geometry returns null. */
export function detectCardOutline(gray: Float32Array, width: number, height: number, guide: GuideBounds): CardOutline | null {
  if (width < 48 || height < 48 || gray.length !== width * height ||
      !(guide.left >= 0 && guide.top >= 0 && guide.right <= 1 && guide.bottom <= 1) ||
      guide.right - guide.left < 0.35 || guide.bottom - guide.top < 0.35) return null;

  const left = findEdge(gray, width, height, guide, "left");
  const right = findEdge(gray, width, height, guide, "right");
  const top = findEdge(gray, width, height, guide, "top");
  const bottom = findEdge(gray, width, height, guide, "bottom");
  if (!left || !right || !top || !bottom) return null;
  const tl = corner(left, top);
  const tr = corner(right, top);
  const br = corner(right, bottom);
  const bl = corner(left, bottom);
  const outline = [tl, tr, br, bl] as const;
  if (outline.some(({ x, y }) => x < 4 || x >= width - 4 || y < 4 || y >= height - 4)) return null;

  const topWidth = distance(tl, tr);
  const bottomWidth = distance(bl, br);
  const leftHeight = distance(tl, bl);
  const rightHeight = distance(tr, br);
  const ratio = (topWidth + bottomWidth) / (leftHeight + rightHeight);
  if (ratio < 0.52 || ratio > 0.92 ||
      Math.min(topWidth, bottomWidth) / Math.max(topWidth, bottomWidth) < 0.68 ||
      Math.min(leftHeight, rightHeight) / Math.max(leftHeight, rightHeight) < 0.68) return null;
  return outline.map(({ x, y }) => ({ x: x / width, y: y / height })) as unknown as CardOutline;
}

/** Inverse projective resampling with bilinear interpolation. A small margin
 * preserves the edge and collector strip when the guide fit is approximate. */
export function rectifyCardPixels(
  source: Uint8ClampedArray, width: number, height: number, outline: CardOutline,
  dest: Uint8ClampedArray, outWidth: number, outHeight: number,
): boolean {
  const [a, b, c, d] = outline;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dx3 = a.x - b.x + c.x - d.x;
  const dy1 = b.y - c.y, dy2 = d.y - c.y, dy3 = a.y - b.y + c.y - d.y;
  const determinant = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(determinant) < 1e-8) return false;
  const g = (dx3 * dy2 - dx2 * dy3) / determinant;
  const h = (dx1 * dy3 - dx3 * dy1) / determinant;
  const ax = b.x - a.x + g * b.x, bx = d.x - a.x + h * d.x;
  const ay = b.y - a.y + g * b.y, by = d.y - a.y + h * d.y;
  const margin = 0.02;
  for (let y = 0; y < outHeight; y++) {
    const v = (y + 0.5) / outHeight * (1 + 2 * margin) - margin;
    for (let x = 0; x < outWidth; x++) {
      const u = (x + 0.5) / outWidth * (1 + 2 * margin) - margin;
      const z = 1 + g * u + h * v;
      if (z < 1e-6) return false;
      const sx = Math.min(width - 1, Math.max(0, (ax * u + bx * v + a.x) / z * width));
      const sy = Math.min(height - 1, Math.max(0, (ay * u + by * v + a.y) / z * height));
      const ix = Math.min(width - 2, Math.floor(sx));
      const iy = Math.min(height - 2, Math.floor(sy));
      const fx = sx - ix, fy = sy - iy;
      const p = 4 * (iy * width + ix);
      const q = 4 * (y * outWidth + x);
      for (let channel = 0; channel < 3; channel++) {
        const row1 = source[p + channel] * (1 - fx) + source[p + 4 + channel] * fx;
        const row2 = source[p + width * 4 + channel] * (1 - fx) + source[p + (width + 1) * 4 + channel] * fx;
        dest[q + channel] = row1 * (1 - fy) + row2 * fy;
      }
      dest[q + 3] = 255;
    }
  }
  return true;
}
