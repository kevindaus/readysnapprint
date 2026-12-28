/** Four-corner perspective correction. */

export interface Point {
  x: number;
  y: number;
}

/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];

/** Row-major 3×3 matrix with h[8] = 1. */
export type Homography = readonly number[];

export const rectQuad = (width: number, height: number): Quad => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width, y: height },
  { x: 0, y: height },
];

/** Solves for the matrix that maps each `from` corner onto its `to` corner. */
export function solveHomography(from: Quad, to: Quad): Homography {
  const rows: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]!;
    const { x: u, y: v } = to[i]!;
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let r = col + 1; r < 8; r++) {
      if (Math.abs(rows[r]![col]!) > Math.abs(rows[pivot]![col]!)) pivot = r;
    }
    if (Math.abs(rows[pivot]![col]!) < 1e-10) {
      throw new Error("The four corners do not form a usable shape.");
    }
    [rows[col], rows[pivot]] = [rows[pivot]!, rows[col]!];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const factor = rows[r]![col]! / rows[col]![col]!;
      for (let c = col; c < 9; c++) rows[r]![c]! -= factor * rows[col]![c]!;
    }
  }
  return [...rows.map((row, i) => row[8]! / row[i]!), 1];
}

export function applyHomography(h: Homography, { x, y }: Point): Point {
  const w = h[6]! * x + h[7]! * y + h[8]!;
  return { x: (h[0]! * x + h[1]! * y + h[2]!) / w, y: (h[3]! * x + h[4]! * y + h[5]!) / w };
}

/** A paper outline seen by a camera is always convex; crossed corners are not. */
export function isConvex(quad: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const c = quad[(i + 2) % 4]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    if (sign && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}

export interface Raster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Flattens the area inside `corners` into a width × height image. */
export function warpPerspective(
  source: Raster,
  corners: Quad,
  width: number,
  height: number,
): Raster & { data: Uint8ClampedArray<ArrayBuffer> } {
  const out = new Uint8ClampedArray(width * height * 4);
  // Works backwards, from output pixel to source position, so there are no holes.
  const h = solveHomography(rectQuad(width, height), corners) as number[];
  const [a, b, c, d, e, f, g, k] = h as [number, number, number, number, number, number, number, number];
  const { data, width: sw, height: sh } = source;
  const maxX = sw - 1;
  const maxY = sh - 1;
  let o = 0;
  for (let row = 0; row < height; row++) {
    const y = row + 0.5;
    for (let col = 0; col < width; col++, o += 4) {
      const x = col + 0.5;
      const w = g * x + k * y + 1;
      const u = Math.min(maxX, Math.max(0, (a * x + b * y + c) / w - 0.5));
      const v = Math.min(maxY, Math.max(0, (d * x + e * y + f) / w - 0.5));
      const x0 = u | 0;
      const y0 = v | 0;
      const fx = u - x0;
      const fy = v - y0;
      const p00 = (y0 * sw + x0) * 4;
      const p10 = x0 < maxX ? p00 + 4 : p00;
      const down = y0 < maxY ? sw * 4 : 0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      for (let ch = 0; ch < 3; ch++) {
        out[o + ch] =
          data[p00 + ch]! * w00 +
          data[p10 + ch]! * w10 +
          data[p00 + down + ch]! * w01 +
          data[p10 + down + ch]! * w11;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}
