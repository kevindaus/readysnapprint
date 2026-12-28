/**
 * Coordinate conversion between the paper (millimeters, origin top-left, y down)
 * and PDF user space (points, origin bottom-left, y up).
 */
import { mmToPt } from "./units";
import type { PrinterProfile } from "./types";

export interface PointPt {
  x: number;
  y: number;
}

export function paperToPdf(xMm: number, yMm: number, paperHeightMm: number): PointPt {
  return { x: mmToPt(xMm), y: mmToPt(paperHeightMm - yMm) };
}

export type Calibration = Pick<
  PrinterProfile,
  "offsetXMm" | "offsetYMm" | "scaleXPct" | "scaleYPct"
>;

export const NO_CALIBRATION: Calibration = {
  offsetXMm: 0,
  offsetYMm: 0,
  scaleXPct: 100,
  scaleYPct: 100,
};

/** Where a paper point is sent so that the printer lands it in the right place. */
export function calibratePoint(xMm: number, yMm: number, c: Calibration) {
  return {
    xMm: xMm * (c.scaleXPct / 100) + c.offsetXMm,
    yMm: yMm * (c.scaleYPct / 100) + c.offsetYMm,
  };
}

/** PDF transformation matrix [a b c d e f], as taken by the `cm` operator. */
export type PdfMatrix = [number, number, number, number, number, number];

/**
 * The same correction as `calibratePoint`, expressed in PDF space so the whole
 * page, glyph outlines included, can be drawn through it.
 *
 * Scaling is anchored at the paper's top-left corner. PDF y grows upwards from the
 * bottom, so the anchor contributes the H·(1 − sy) term.
 */
export function calibrationMatrix(c: Calibration, paperHeightMm: number): PdfMatrix {
  const sx = c.scaleXPct / 100;
  const sy = c.scaleYPct / 100;
  return [sx, 0, 0, sy, mmToPt(c.offsetXMm), mmToPt(paperHeightMm * (1 - sy) - c.offsetYMm)];
}
