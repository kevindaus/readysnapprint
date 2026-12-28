/** Canvas drawing in millimeters. Callers have already scaled the context to px/mm. */
import type Konva from "konva";
import {
  checkMark, checkMarkStrokeMm, fieldBaselines, isChecked, layoutText,
} from "../../core/text-layout";
import type { TemplateField } from "../../core/types";
import { MM_PER_INCH, ptToMm, type Unit } from "../../core/units";
import { canvasFont, canvasMeasure, charWidth } from "../../platform/fonts";

export const COLORS = {
  ink: "#000000",
  guide: "#7cc7e2",
  guidePale: "rgba(124, 199, 226, 0.22)",
  guideDeep: "#0b6a8e",
  alarm: "#b8125e",
  alarmPale: "rgba(184, 18, 94, 0.12)",
  ruler: "#f5f8f9",
  rulerText: "#52656f",
};

/** Browsers round very small font sizes, so text is set large and scaled down. */
const TEXT_SCALE = 50;

export const fieldLayout = (field: TemplateField, value: string) =>
  layoutText(field, value, canvasMeasure(field.fontFamily, field.bold));

export function drawInk(context: Konva.Context, field: TemplateField, value: string) {
  const c = context._context;
  c.save();
  c.fillStyle = COLORS.ink;
  c.strokeStyle = COLORS.ink;
  if (field.dataType === "checkbox") {
    if (isChecked(value)) {
      c.lineWidth = checkMarkStrokeMm(field);
      c.beginPath();
      for (const [x1, y1, x2, y2] of checkMark(field)) {
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
      }
      c.stroke();
    }
  } else if (field.dataType !== "signature" && value) {
    const layout = fieldLayout(field, value);
    const sizeMm = ptToMm(layout.fontSizePt);
    const spacing = ptToMm(field.letterSpacingPt);
    c.font = canvasFont(field.fontFamily, field.bold, sizeMm * TEXT_SCALE);
    c.textBaseline = "alphabetic";
    c.scale(1 / TEXT_SCALE, 1 / TEXT_SCALE);
    for (const line of layout.lines) {
      let x = line.xMm;
      for (const char of line.text) {
        c.fillText(char, x * TEXT_SCALE, line.baselineYMm * TEXT_SCALE);
        x += charWidth(char, field.fontFamily, field.bold) * sizeMm + spacing;
      }
    }
  }
  c.restore();
}

/** The non-printing parts of a field: baselines, and its name while it is empty. */
export function drawGuides(context: Konva.Context, field: TemplateField, value: string, zoom: number) {
  const c = context._context;
  c.save();
  c.lineWidth = 1 / zoom;
  c.strokeStyle = COLORS.guideDeep;
  if (field.dataType !== "checkbox") {
    c.setLineDash([3 / zoom, 2 / zoom]);
    c.beginPath();
    for (const y of fieldBaselines(field)) {
      c.moveTo(field.xMm, y);
      c.lineTo(field.xMm + field.widthMm, y);
    }
    c.stroke();
  }
  if (!value && field.dataType !== "checkbox") {
    const size = Math.min(field.heightMm * 0.6, 11 / zoom);
    c.beginPath();
    c.rect(field.xMm, field.yMm, field.widthMm, field.heightMm);
    c.clip();
    c.fillStyle = COLORS.guideDeep;
    c.font = `500 ${size * TEXT_SCALE}px "Public Sans Variable", sans-serif`;
    c.textBaseline = "top";
    c.scale(1 / TEXT_SCALE, 1 / TEXT_SCALE);
    c.fillText(field.label, (field.xMm + 1 / zoom + 0.4) * TEXT_SCALE, (field.yMm + 0.3) * TEXT_SCALE);
  }
  c.restore();
}

export function drawGrid(context: Konva.Context, widthMm: number, heightMm: number, zoom: number) {
  const c = context._context;
  c.save();
  c.strokeStyle = COLORS.guide;
  const lines = (step: number, alpha: number, skip: number) => {
    c.globalAlpha = alpha;
    c.lineWidth = 1 / zoom;
    c.beginPath();
    for (let i = 0; i * step <= widthMm; i++) {
      if (skip && i % skip === 0) continue;
      c.moveTo(i * step, 0);
      c.lineTo(i * step, heightMm);
    }
    for (let i = 0; i * step <= heightMm; i++) {
      if (skip && i % skip === 0) continue;
      c.moveTo(0, i * step);
      c.lineTo(widthMm, i * step);
    }
    c.stroke();
  };
  if (zoom >= 5) lines(1, 0.35, 10);
  lines(10, 0.6, 0);
  c.restore();
}

/** Picks tick distances so that numbers never collide at any zoom. */
function rulerSteps(unit: Unit, zoom: number) {
  const pxPerUnit = unit === "mm" ? zoom : zoom * MM_PER_INCH;
  const choices = unit === "mm" ? [5, 10, 20, 50, 100, 200] : [0.5, 1, 2, 5, 10];
  const major = choices.find((step) => step * pxPerUnit >= 42) ?? choices.at(-1)!;
  const parts = unit === "mm" ? [10, 5, 2] : [16, 8, 4, 2];
  // Ticks closer than 4 px merge into a grey band.
  const divisions =
    parts.find((n) => (major / n) * pxPerUnit >= 4 && (unit === "in" || Number.isInteger(major / n))) ?? 1;
  return { major, divisions, mmPerUnit: unit === "mm" ? 1 : MM_PER_INCH };
}

export const RULER_PX = 24;

export function drawRuler(
  context: Konva.Context,
  axis: "x" | "y",
  { lengthPx, origin, zoom, unit, paperMm, highlight }: {
    lengthPx: number; origin: number; zoom: number; unit: Unit; paperMm: number;
    highlight: [number, number] | null;
  },
) {
  const c = context._context;
  c.save();
  // The vertical ruler is the horizontal one mirrored across the diagonal.
  if (axis === "y") c.transform(0, 1, 1, 0, 0, 0);
  c.fillStyle = COLORS.ruler;
  c.fillRect(0, 0, lengthPx, RULER_PX);
  if (highlight) {
    c.fillStyle = COLORS.guide;
    c.fillRect(origin + highlight[0] * zoom, 0, (highlight[1] - highlight[0]) * zoom, RULER_PX);
  }
  const { major, divisions, mmPerUnit } = rulerSteps(unit, zoom);
  const minor = major / divisions;
  c.strokeStyle = COLORS.rulerText;
  c.fillStyle = COLORS.rulerText;
  c.font = '10px "Public Sans Variable", sans-serif';
  c.lineWidth = 1;
  c.beginPath();
  const count = Math.floor(paperMm / mmPerUnit / minor + 1e-9);
  for (let i = 0; i <= count; i++) {
    const at = Math.round(origin + i * minor * mmPerUnit * zoom) + 0.5;
    if (at < RULER_PX || at > lengthPx) continue;
    const isMajor = i % divisions === 0;
    const isHalf = divisions % 2 === 0 && i % (divisions / 2) === 0;
    c.moveTo(at, RULER_PX);
    c.lineTo(at, RULER_PX - (isMajor ? 10 : isHalf ? 7 : 4));
    if (isMajor) {
      const label = String(Number((i * minor).toFixed(2)));
      if (axis === "x") {
        c.fillText(label, at + 3, 10);
      } else {
        c.save();
        c.transform(0, 1, 1, 0, 0, 0);
        c.translate(10, at - 3);
        c.rotate(-Math.PI / 2);
        c.fillText(label, 0, 0);
        c.restore();
      }
    }
  }
  c.moveTo(0, RULER_PX - 0.5);
  c.lineTo(lengthPx, RULER_PX - 0.5);
  c.stroke();
  c.restore();
}
