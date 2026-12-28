import { describe, expect, it } from "vitest";
import { OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { generatePdf, type PdfRequest } from "../src/core/pdf-engine";
import { newField } from "../src/core/types";
import { calibratePoint, calibrationMatrix } from "../src/core/transform";
import { PAPER_PRESETS, mmToPt } from "../src/core/units";
import { TEXT_INSET_MM } from "../src/core/text-layout";
import { loadFont, readPdf } from "./helpers";

const A4 = { widthMm: 210, heightMm: 297 };
// A valid 1×1 PNG.
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);
const field = newField({ label: "Payee", xMm: 30, yMm: 50, widthMm: 80, heightMm: 8, baselineOffsetMm: 2 });

const make = (extra: Partial<PdfRequest> = {}) =>
  generatePdf({
    title: "t", paper: A4, fields: [field], records: [{ [field.id]: "Juan" }], mode: "overlay", loadFont, ...extra,
  });

describe("generatePdf", () => {
  it.each(PAPER_PRESETS)("sets the exact page size for $name", async (paper) => {
    const { pages } = await readPdf((await make({ paper })).bytes);
    const [x0, y0, x1, y1] = pages[0]!.view as number[];
    expect([x0, y0]).toEqual([0, 0]);
    expect(x1).toBeCloseTo(paper.widthMm * 2.83465, 1);
    expect(y1).toBeCloseTo(paper.heightMm * 2.83465, 1);
  });

  it("puts the baseline at the stored millimeter position", async () => {
    const { pages } = await readPdf((await make()).bytes);
    const text = pages[0]!.texts[0]!;
    expect(text.text).toBe("Juan");
    expect(text.xMm).toBeCloseTo(30 + TEXT_INSET_MM, 3);
    expect(text.yMm).toBeCloseTo(50 + 8 - 2, 3);
    expect(text.sizePt).toBeCloseTo(10, 3);
  });

  it("applies the printer profile to the overlay", async () => {
    const calibration = { offsetXMm: 1.5, offsetYMm: -2, scaleXPct: 101, scaleYPct: 99 };
    const { pages } = await readPdf((await make({ calibration })).bytes);
    const expected = calibratePoint(30 + TEXT_INSET_MM, 56, calibration);
    expect(pages[0]!.texts[0]!.xMm).toBeCloseTo(expected.xMm, 3);
    expect(pages[0]!.texts[0]!.yMm).toBeCloseTo(expected.yMm, 3);
    expect(expected.yMm).toBeCloseTo(56 * 0.99 - 2, 6);
  });

  it("never applies the printer profile to a digital copy", async () => {
    const calibration = { offsetXMm: 9, offsetYMm: 9, scaleXPct: 110, scaleYPct: 110 };
    const { pages } = await readPdf((await make({ mode: "digital", calibration })).bytes);
    expect(pages[0]!.texts[0]!.xMm).toBeCloseTo(30 + TEXT_INSET_MM, 3);
  });

  it("draws the background in digital mode only", async () => {
    const images = async (mode: "digital" | "overlay") => {
      const { pages } = await readPdf((await make({ mode, background: PNG })).bytes);
      return pages[0]!.operators.fnArray.filter((op) => op === OPS.paintImageXObject).length;
    };
    expect(await images("digital")).toBe(1);
    expect(await images("overlay")).toBe(0);
  });

  it("asks viewers for actual size", async () => {
    const { doc } = await readPdf((await make()).bytes);
    const preferences = new Map(Object.entries(Object.fromEntries((await doc.getViewerPreferences()) as never)));
    expect(preferences.get("PrintScaling")).toBe("None");
  });

  it("makes one page per record", async () => {
    const records = ["Ana", "Ben", "Cy"].map((v) => ({ [field.id]: v }));
    const { pages } = await readPdf((await make({ records })).bytes);
    expect(pages.map((p) => p.texts[0]!.text)).toEqual(["Ana", "Ben", "Cy"]);
  });

  it("prints accents and the peso sign", async () => {
    const { bytes, warnings } = await make({ records: [{ [field.id]: "₱1,500 Niño" }] });
    expect(warnings).toEqual([]);
    expect((await readPdf(bytes)).pages[0]!.texts.map((t) => t.text).join("")).toBe("₱1,500 Niño");
  });

  it("warns about unprintable and oversized text", async () => {
    const { warnings } = await make({
      fields: [{ ...field, widthMm: 10, maxChars: 5 }],
      records: [{ [field.id]: "漢 far too long to fit in here" }],
    });
    expect(warnings.map((w) => w.problem)).toEqual([
      "is too long for its box",
      "is longer than 5 characters",
      "has characters the font cannot print: 漢",
    ]);
  });

  it("spaces letters by the requested amount", async () => {
    const width = async (letterSpacingPt: number) => {
      const mono = { ...field, fontFamily: "mono" as const, letterSpacingPt };
      const { pages } = await readPdf((await make({ fields: [mono], records: [{ [field.id]: "12345" }] })).bytes);
      const { texts } = pages[0]!;
      const last = texts.at(-1)!;
      return last.xMm + last.widthMm - texts[0]!.xMm;
    };
    const extra = (await width(4)) - (await width(0));
    // Viewers count the gap after the final letter differently: 4 or 5 gaps.
    expect(mmToPt(extra)).toBeGreaterThan(15.9);
    expect(mmToPt(extra)).toBeLessThan(20.1);
  });
});

describe("calibrationMatrix", () => {
  it("agrees with calibratePoint after the origin flip", () => {
    const c = { offsetXMm: -0.7, offsetYMm: 1.2, scaleXPct: 100.4, scaleYPct: 99.3 };
    const [a, , , d, e, f] = calibrationMatrix(c, 297);
    const p = calibratePoint(40, 250, c);
    expect(a * mmToPt(40) + e).toBeCloseTo(mmToPt(p.xMm), 6);
    expect(d * mmToPt(297 - 250) + f).toBeCloseTo(mmToPt(297 - p.yMm), 6);
  });
});
