/** The printer test sheet, and the maths that turns its measurements into a profile. */
import { PDFDocument, StandardFonts, concatTransformationMatrix, popGraphicsState, pushGraphicsState, rgb } from "pdf-lib";
import { lockPrintScale } from "./pdf-engine";
import { NO_CALIBRATION, calibrationMatrix, paperToPdf, type Calibration } from "./transform";
import { mmToPt } from "./units";

/** Distance from each paper edge to the crosshairs: clear of every printer's margin. */
export const CROSS_INSET_MM = 20;
const CROSS_ARM_MM = 8;

export interface PaperSize {
  widthMm: number;
  heightMm: number;
}

/** Small paper gets a smaller inset, so the four crosshairs never collide. */
export const crossInset = (paper: PaperSize) =>
  Math.min(CROSS_INSET_MM, Math.floor(Math.min(paper.widthMm, paper.heightMm) / 4));

/** The four ruler readings the user takes from a printed sheet. */
export interface Measurements {
  /** Left paper edge → centre of the top-left crosshair. */
  leftMm: number;
  /** Top paper edge → centre of the top-left crosshair. */
  topMm: number;
  /** Centre of top-left crosshair → centre of top-right crosshair. */
  spanXMm: number;
  /** Centre of top-left crosshair → centre of bottom-left crosshair. */
  spanYMm: number;
}

export function expectedMeasurements(paper: PaperSize): Measurements {
  const inset = crossInset(paper);
  return {
    leftMm: inset,
    topMm: inset,
    spanXMm: paper.widthMm - 2 * inset,
    spanYMm: paper.heightMm - 2 * inset,
  };
}

/**
 * The printer maps a requested position p to a·p + b. Sending p/a − b/a instead
 * makes it land on p, so the profile's scale is 1/a and its offset is −b/a.
 */
export function calibrationFromMeasurements(paper: PaperSize, m: Measurements): Calibration {
  const expected = expectedMeasurements(paper);
  const axis = (origin: number, span: number, nominalOrigin: number, nominalSpan: number) => {
    const a = span / nominalSpan;
    const b = origin - a * nominalOrigin;
    return { scalePct: 100 / a, offsetMm: -b / a };
  };
  const x = axis(m.leftMm, m.spanXMm, expected.leftMm, expected.spanXMm);
  const y = axis(m.topMm, m.spanYMm, expected.topMm, expected.spanYMm);
  const round = (n: number) => Math.round(n * 1000) / 1000 + 0;
  return {
    offsetXMm: round(x.offsetMm),
    offsetYMm: round(y.offsetMm),
    scaleXPct: round(x.scalePct),
    scaleYPct: round(y.scalePct),
  };
}

/**
 * Draws the sheet. Pass a calibration to print a check sheet through an existing
 * profile: its crosshairs should then measure exactly right.
 */
export async function generateCalibrationSheet(
  paper: PaperSize,
  calibration: Calibration = NO_CALIBRATION,
  profileName?: string,
): Promise<Uint8Array> {
  const { widthMm: w, heightMm: h } = paper;
  const inset = crossInset(paper);
  const doc = await PDFDocument.create();
  doc.setTitle("ReadySnapPrint calibration sheet");
  lockPrintScale(doc);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([mmToPt(w), mmToPt(h)]);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...calibrationMatrix(calibration, h)),
  );

  const line = (x1: number, y1: number, x2: number, y2: number, thicknessMm = 0.15) =>
    page.drawLine({
      start: paperToPdf(x1, y1, h),
      end: paperToPdf(x2, y2, h),
      thickness: mmToPt(thicknessMm),
      color: rgb(0, 0, 0),
    });
  const text = (value: string, x: number, y: number, size = 8, face = font) =>
    page.drawText(value, { ...paperToPdf(x, y, h), size, font: face });

  const corners = [
    [inset, inset],
    [w - inset, inset],
    [inset, h - inset],
    [w - inset, h - inset],
  ] as const;
  const arm = Math.min(CROSS_ARM_MM, inset * 0.45);
  for (const [x, y] of corners) {
    line(x - arm, y, x + arm, y);
    line(x, y - arm, x, y + arm);
    page.drawCircle({
      ...paperToPdf(x, y, h),
      size: mmToPt(arm / 2.5),
      borderWidth: mmToPt(0.15),
      borderColor: rgb(0, 0, 0),
    });
  }

  // Rulers run between the crosshairs: zero sits on the top-left crosshair.
  const tick = (i: number) => (i % 10 === 0 ? 4 : i % 5 === 0 ? 2.8 : 1.6);
  const rulerY = inset + arm + 3;
  const rulerX = inset + arm + 3;
  const spanX = Math.floor(w - 2 * inset);
  const spanY = Math.floor(h - 2 * inset);
  for (let i = 0; i <= spanX; i++) {
    line(inset + i, rulerY, inset + i, rulerY + tick(i), 0.1);
    if (i % 10 === 0 && i > 0) text(String(i), inset + i - 1.6, rulerY + 7, 6);
  }
  for (let i = 0; i <= spanY; i++) {
    // Leaves room for the horizontal ruler and its numbers.
    if (inset + i < rulerY + 9) continue;
    line(rulerX, inset + i, rulerX + tick(i), inset + i, 0.1);
    if (i % 10 === 0 && i > 0) text(String(i), rulerX + 5, inset + i + 0.8, 6);
  }

  const left = rulerX + 16;
  let y = rulerY + 17;
  const lineGap = h < 120 ? 4.2 : 6;
  const expected = expectedMeasurements(paper);
  const mm = (n: number) => `${Math.round(n * 100) / 100} mm`;
  text("Printer calibration sheet", left, y, h < 120 ? 10 : 14, bold);
  y += lineGap * 1.2;
  const notes = [
    profileName ? `Printed through profile: ${toWinAnsi(profileName)}` : "Printed with no correction.",
    `Paper: ${mm(w)} x ${mm(h)}. Print at 100% (actual size).`,
    "Measure to the centre of the crosshairs with a ruler:",
    `A. Left paper edge to top-left crosshair: should be ${mm(expected.leftMm)}`,
    `B. Top paper edge to top-left crosshair: should be ${mm(expected.topMm)}`,
    `C. Top-left to top-right crosshair: should be ${mm(expected.spanXMm)}`,
    `D. Top-left to bottom-left crosshair: should be ${mm(expected.spanYMm)}`,
  ];
  for (const note of notes) {
    text(note, left, y, h < 120 ? 7 : 9);
    y += lineGap;
  }

  page.pushOperators(popGraphicsState());
  return doc.save({ useObjectStreams: false });
}

/** The built-in Helvetica covers only Latin-1; anything else would throw. */
const toWinAnsi = (value: string) =>
  value.replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
