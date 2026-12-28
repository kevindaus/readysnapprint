/**
 * Decides where each line of a field's text sits on the paper.
 *
 * The canvas and the PDF engine share this module and differ only in the `measure`
 * function they pass in, so what the editor shows is what gets printed.
 */
import { mmToPt, ptToMm } from "./units";
import type { TemplateField } from "./types";

/** Width in points of `text` set at 1pt, without kerning or letter spacing. */
export type Measure = (text: string) => number;

export interface LaidOutLine {
  text: string;
  xMm: number;
  /** Distance from the top of the paper to the baseline. */
  baselineYMm: number;
}

export interface TextLayout {
  lines: LaidOutLine[];
  fontSizePt: number;
  /** The text is larger than its box even at the smallest allowed size. */
  overflows: boolean;
}

/** Keeps text off the printed box border. */
export const TEXT_INSET_MM = 0.5;
export const MIN_FONT_SIZE_PT = 5;
const SHRINK_STEP_PT = 0.25;
const LINE_HEIGHT = 1.15;
const ASCENT = 0.905;
const DESCENT = 0.212;

const EPSILON = 1e-6;

/** The baselines of an empty field, for drawing its guides. */
export function fieldBaselines(field: TemplateField, fontSizePt = field.fontSizePt): number[] {
  if (!field.multiline) return [field.yMm + field.heightMm - field.baselineOffsetMm];
  const first = field.yMm + ptToMm(fontSizePt * ASCENT);
  const step = ptToMm(fontSizePt * LINE_HEIGHT);
  const bottom = field.yMm + field.heightMm - ptToMm(fontSizePt * DESCENT) + EPSILON;
  const baselines = [first];
  for (let y = first + step; y <= bottom; y += step) baselines.push(y);
  return baselines;
}

function lineWidthPt(text: string, sizePt: number, spacingPt: number, measure: Measure) {
  const gaps = Math.max(0, [...text].length - 1);
  return measure(text) * sizePt + gaps * spacingPt;
}

function wrap(text: string, fits: (line: string) => boolean): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (!line || fits(candidate)) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Collapses line breaks for single-line fields and drops control characters. */
export function printableText(value: string, multiline: boolean): string {
  const unified = value.replace(/\r\n?/g, "\n").replace(/\t/g, " ");
  const joined = multiline ? unified : unified.replace(/\s*\n\s*/g, ", ");
  // eslint-disable-next-line no-control-regex
  return joined.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim();
}

export function layoutText(field: TemplateField, value: string, measure: Measure): TextLayout {
  const text = printableText(value, field.multiline);
  if (!text) return { lines: [], fontSizePt: field.fontSizePt, overflows: false };

  const available = mmToPt(Math.max(0, field.widthMm - 2 * TEXT_INSET_MM));

  const attempt = (sizePt: number) => {
    const fits = (line: string) =>
      lineWidthPt(line, sizePt, field.letterSpacingPt, measure) <= available + EPSILON;
    const lines = field.multiline ? wrap(text, fits) : [text];
    const enoughRows = !field.multiline || lines.length <= fieldBaselines(field, sizePt).length;
    return { lines, sizePt, ok: enoughRows && lines.every(fits) };
  };

  let result = attempt(field.fontSizePt);
  if (field.autoShrink) {
    while (!result.ok && result.sizePt > MIN_FONT_SIZE_PT) {
      result = attempt(Math.max(MIN_FONT_SIZE_PT, result.sizePt - SHRINK_STEP_PT));
    }
  }

  const { lines, sizePt } = result;
  const first = fieldBaselines(field, sizePt)[0]!;
  const step = ptToMm(sizePt * LINE_HEIGHT);
  return {
    fontSizePt: sizePt,
    overflows: !result.ok,
    lines: lines.map((line, i) => {
      const slack =
        field.widthMm -
        2 * TEXT_INSET_MM -
        ptToMm(lineWidthPt(line, sizePt, field.letterSpacingPt, measure));
      const shift = field.align === "right" ? slack : field.align === "center" ? slack / 2 : 0;
      return { text: line, xMm: field.xMm + TEXT_INSET_MM + shift, baselineYMm: first + i * step };
    }),
  };
}

/** The two strokes of a checkbox's X mark: [x1, y1, x2, y2] in millimeters. */
export function checkMark(field: TemplateField): [number, number, number, number][] {
  const side = Math.min(field.widthMm, field.heightMm) * 0.7;
  const x = field.xMm + (field.widthMm - side) / 2;
  const y = field.yMm + (field.heightMm - side) / 2;
  return [
    [x, y, x + side, y + side],
    [x + side, y, x, y + side],
  ];
}

export const checkMarkStrokeMm = (field: TemplateField) =>
  Math.max(0.3, Math.min(field.widthMm, field.heightMm) * 0.1);

export const isChecked = (value: string | undefined) =>
  /^(true|yes|y|x|1|on|checked|✓|✔)$/i.test((value ?? "").trim());
