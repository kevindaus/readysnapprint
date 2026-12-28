import { describe, expect, it } from "vitest";
import {
  calibrationFromMeasurements, expectedMeasurements, generateCalibrationSheet,
} from "../src/core/calibration";
import { batchFileName, csvToRecords, guessMapping, parseCsv } from "../src/core/csv";
import { applyHomography, isConvex, rectQuad, solveHomography, warpPerspective, type Quad } from "../src/core/homography";
import { layoutText } from "../src/core/text-layout";
import { calibratePoint } from "../src/core/transform";
import { newField } from "../src/core/types";
import { matchPaper, ptToMm } from "../src/core/units";
import { formatCurrency, formatDate, formatTin, matchValues } from "../src/core/values";
import { parseAutofill } from "../src/ai/autofill";
import { parseDetection } from "../src/ai/detection";
import { readPdf } from "./helpers";

const A4 = { widthMm: 210, heightMm: 297 };

describe("calibration", () => {
  it("changes nothing for a perfect printer", () => {
    expect(calibrationFromMeasurements(A4, expectedMeasurements(A4))).toEqual({
      offsetXMm: 0, offsetYMm: 0, scaleXPct: 100, scaleYPct: 100,
    });
  });

  it("cancels out a printer that shifts and stretches", () => {
    // A printer that prints 0.5% wide, 0.3% short, 1.8 mm right and 2.4 mm up.
    const printer = (x: number, y: number) => ({ x: x * 1.005 + 1.8, y: y * 0.997 - 2.4 });
    const topLeft = printer(20, 20);
    const bottomRight = printer(190, 277);
    const profile = calibrationFromMeasurements(A4, {
      leftMm: topLeft.x, topMm: topLeft.y,
      spanXMm: bottomRight.x - topLeft.x, spanYMm: bottomRight.y - topLeft.y,
    });
    for (const [x, y] of [[0, 0], [105, 148], [200, 290]] as const) {
      const sent = calibratePoint(x, y, profile);
      const landed = printer(sent.xMm, sent.yMm);
      expect(landed.x).toBeCloseTo(x, 2);
      expect(landed.y).toBeCloseTo(y, 2);
    }
  });

  it("makes a sheet for every size, even with a non-Latin profile name", async () => {
    for (const paper of [A4, { widthMm: 203.2, heightMm: 76.2 }]) {
      const { pages } = await readPdf(await generateCalibrationSheet(paper, undefined, "Epson 東京"));
      expect(pages).toHaveLength(1);
      const all = pages[0]!.texts;
      expect(all.some((t) => t.text.includes("Epson"))).toBe(true);
      expect(Math.max(...all.map((t) => t.yMm))).toBeLessThan(paper.heightMm);
      expect(Math.max(...all.map((t) => t.xMm + t.widthMm))).toBeLessThan(paper.widthMm);
    }
  });
});

describe("homography", () => {
  const skewed: Quad = [{ x: 12, y: 8 }, { x: 90, y: 15 }, { x: 95, y: 88 }, { x: 5, y: 80 }];

  it("maps each corner exactly", () => {
    const h = solveHomography(rectQuad(210, 297), skewed);
    rectQuad(210, 297).forEach((corner, i) => {
      const p = applyHomography(h, corner);
      expect(p.x).toBeCloseTo(skewed[i]!.x, 8);
      expect(p.y).toBeCloseTo(skewed[i]!.y, 8);
    });
  });

  it("flattens a skewed page back to its original", () => {
    // Paint a page into perspective, then undo it.
    const size = 100;
    const toPage = solveHomography(skewed, rectQuad(size, size));
    const photo = { data: new Uint8ClampedArray(size * size * 4), width: size, height: size };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const p = applyHomography(toPage, { x: x + 0.5, y: y + 0.5 });
        photo.data[(y * size + x) * 4] = p.x * 2;
        photo.data[(y * size + x) * 4 + 1] = p.y * 2;
      }
    }
    const flat = warpPerspective(photo, skewed, size, size);
    for (const [x, y] of [[10, 10], [50, 50], [85, 20], [20, 85]] as const) {
      expect(Math.abs(flat.data[(y * size + x) * 4]! - x * 2)).toBeLessThan(4);
      expect(Math.abs(flat.data[(y * size + x) * 4 + 1]! - y * 2)).toBeLessThan(4);
    }
  });

  it("rejects crossed corners", () => {
    expect(isConvex(skewed)).toBe(true);
    expect(isConvex([skewed[0], skewed[2], skewed[1], skewed[3]])).toBe(false);
  });
});

describe("layoutText", () => {
  const half = (text: string) => [...text].length * 0.5;

  it("aligns right and centre", () => {
    const base = { xMm: 10, widthMm: 50 };
    const width = ptToMm(4 * 0.5 * 10);
    const right = layoutText(newField({ ...base, align: "right" }), "1234", half).lines[0]!;
    expect(right.xMm + width).toBeCloseTo(59.5, 6);
    const centre = layoutText(newField({ ...base, align: "center" }), "1234", half).lines[0]!;
    expect(centre.xMm + width / 2).toBeCloseTo(35, 6);
  });

  it("shrinks to fit only when allowed", () => {
    const text = "x".repeat(34);
    const shrunk = layoutText(newField({ widthMm: 50 }), text, half);
    expect(shrunk.fontSizePt).toBeLessThan(10);
    expect(shrunk.overflows).toBe(false);
    const fixed = layoutText(newField({ widthMm: 50, autoShrink: false }), text, half);
    expect(fixed).toMatchObject({ fontSizePt: 10, overflows: true });
  });

  it("wraps multi-line fields inside the box", () => {
    const field = newField({ widthMm: 40, heightMm: 20, multiline: true });
    const layout = layoutText(field, "12 Mabini Street Barangay San Roque\nQuezon City", half);
    expect(layout.lines.length).toBeGreaterThan(2);
    expect(layout.lines.at(-1)!.baselineYMm).toBeLessThan(field.yMm + 20);
  });
});

describe("values", () => {
  it("formats only what it is sure about", () => {
    expect(formatDate("2026-03-04", "MM/DD/YYYY")).toBe("03/04/2026");
    expect(formatDate("2026-03-04", "D MMMM YYYY")).toBe("4 March 2026");
    expect(formatDate("2026-12-14", "MMMM D, YYYY")).toBe("December 14, 2026");
    expect(formatDate("03/04/2026", "DD/MM/YYYY")).toBe("03/04/2026");
    expect(formatCurrency("1234567.5")).toBe("1,234,567.50");
    expect(formatCurrency("0.5")).toBe("0.50");
    expect(formatCurrency("ten pesos")).toBe("ten pesos");
    expect(formatTin("123456789000")).toBe("123-456-789-000");
    expect(formatTin("12-34")).toBe("12-34");
  });

  it("matches saved data by key or label", () => {
    const field = newField({ key: "payee_name", label: "Pay to the order of" });
    expect(matchValues([field], { "Payee Name": "Ana" })).toEqual({ [field.id]: "Ana" });
    expect(matchValues([field], { PAY_TO_THE_ORDER_OF: "Ben" })).toEqual({ [field.id]: "Ben" });
  });
});

describe("csv", () => {
  it("maps columns to fields and formats values", () => {
    const amount = newField({ key: "amount", dataType: "currency" });
    const memo = newField({ key: "memo" });
    const csv = parseCsv('\uFEFFAmount,Payee\n1500,"Cruz, Ana"\n');
    const mapping = guessMapping([amount, memo], csv.headers);
    expect(mapping).toEqual({ [amount.id]: "Amount" });
    expect(csvToRecords([amount, memo], csv.rows, mapping, { [memo.id]: "Rent" })).toEqual([
      { [amount.id]: "1,500.00", [memo.id]: "Rent" },
    ]);
  });

  it("refuses damaged or empty files", () => {
    expect(() => parseCsv("a,b\n1,2,3\n")).toThrow(/data row 1/);
    expect(() => parseCsv("a,b\n")).toThrow(/no data rows/);
    expect(parseCsv("name\nAna\n").rows).toEqual([{ name: "Ana" }]);
  });

  it("makes safe file names", () => {
    expect(batchFileName(0, 12, "A/B: Cruz")).toBe("01 A B Cruz.pdf");
    expect(batchFileName(9, 12, "..")).toBe("10.pdf");
  });
});

describe("AI answers", () => {
  it("converts the 0–1000 grid to millimeters", () => {
    const [field] = parseDetection(
      { fields: [{ label: "Date", data_type: "date", box_2d: [100, 500, 120, 900], font_size_pt: 11, max_chars: null, multiline: false }] },
      A4,
    );
    expect(field).toMatchObject({ xMm: 105, yMm: 29.7, widthMm: 84, heightMm: 5.94, fontSizePt: 11, dataType: "date", key: "date" });
  });

  it("survives bad boxes, swapped edges, duplicates and thin lines", () => {
    const item = (box_2d: unknown, extra = {}) => ({ label: "Name", data_type: "text", box_2d, font_size_pt: 10, max_chars: 0, ...extra });
    const fields = parseDetection(
      { fields: [item([1, 2]), item(null), item([500, 900, 480, 100]), item([500, 100, 502, 900]), item([0, 0, 0, 0]), null] },
      A4,
    );
    expect(fields.map((f) => f.key)).toEqual(["name", "name_2"]);
    expect(fields[1]!.heightMm).toBe(3.5);
    expect(fields[1]!.yMm + fields[1]!.heightMm).toBeCloseTo(149.094, 3);
    expect(() => parseDetection({}, A4)).toThrow();
  });

  it("ignores values for unknown fields", () => {
    const date = newField({ dataType: "date" });
    const sign = newField({ dataType: "signature" });
    const box = newField({ dataType: "checkbox" });
    const json = { values: [
      { field: 0, value: "2026-01-05" }, { field: 1, value: "true" }, { field: 7, value: "x" }, { field: 0.5, value: "x" },
    ] };
    expect(parseAutofill(json, [sign, date, box])).toEqual({ [date.id]: "01/05/2026", [box.id]: "true" });
  });
});

it("recognises paper from a measured size", () => {
  expect(matchPaper(209.9, 297.04).name).toBe("A4");
  expect(matchPaper(100.1234, 50)).toEqual({ name: "Custom", widthMm: 100.123, heightMm: 50 });
});
